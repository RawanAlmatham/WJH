import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  fitnessExerciseFields,
  fitnessLogFields,
  fitnessRoutineFields,
  fitnessCheckinFields,
  fitnessSummary,
  fitnessWeek,
  fitnessWeekday,
  lastSets,
} from "../shared/fitness";
import { assistantAction, assistantPlan } from "../shared/assistant";
import {
  validateBoardActions,
  type AssistantBoardContext,
} from "./assistantBoard";
import {
  BOARD_TEMPLATE_LABELS,
  boardTemplates,
} from "../shared/boardTemplates";

describe("fitness week and summary", () => {
  it("builds a Sunday-first week around any day", () => {
    expect(fitnessWeekday("2026-11-29")).toBe(0); // Sunday
    expect(fitnessWeek("2026-12-03")).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(fitnessWeek("2026-11-28")[6]).toBe("2026-11-28"); // Saturday
    expect(fitnessWeek("2026-12-31")[0]).toBe("2026-12-27");
  });
  it("counts only this week's logs and completed days", () => {
    const week = fitnessWeek("2026-12-02");
    expect(
      fitnessSummary(
        [
          { date: "2026-11-30", minutes: 30 },
          { date: "2026-12-01", minutes: 20 },
          { date: "2026-11-28", minutes: 90 },
        ],
        ["2026-11-30", "2026-11-20"],
        week
      )
    ).toEqual({ sessions: 2, minutes: 50, doneDays: 1 });
  });
  it("prefills each exercise from its latest recorded set", () => {
    const set = (exerciseId: number, weightKg: number) => ({
      exerciseId,
      name: "x",
      weightKg,
      reps: 10,
    });
    const result = lastSets([
      { id: 1, date: "2026-11-01", sets: [set(5, 10)] },
      { id: 3, date: "2026-11-08", sets: [set(5, 12.5)] },
      { id: 2, date: "2026-11-08", sets: [set(5, 11), set(6, 4)] },
    ]);
    expect(result.get("id:5")?.weightKg).toBe(12.5);
    expect(result.get("id:6")?.weightKg).toBe(4);
  });
});

describe("fitness input rules", () => {
  it("stores only http(s) library links", () => {
    const base = { name: "مرونة", category: "" };
    expect(() =>
      fitnessExerciseFields.parse({ ...base, url: "https://example.com/a" })
    ).not.toThrow();
    for (const url of ["javascript:alert(1)", "data:text/html,x", "ftp://a"])
      expect(() => fitnessExerciseFields.parse({ ...base, url })).toThrow();
    expect(fitnessExerciseFields.parse({ ...base, url: null }).url).toBeNull();
  });
  it("bounds minutes, weights, reps and set counts", () => {
    const log = {
      date: "2026-11-28",
      title: "جلسة",
      minutes: 30,
      routineId: null,
      sets: [
        {
          exerciseId: 1,
          name: "تمرين",
          weightKg: 12.345,
          reps: 10,
          done: true,
        },
      ],
    };
    expect(fitnessLogFields.parse(log).sets[0].weightKg).toBe(12.35);
    expect(() => fitnessLogFields.parse({ ...log, minutes: 601 })).toThrow();
    expect(() =>
      fitnessLogFields.parse({ ...log, date: "2026-02-30" })
    ).toThrow();
    expect(() =>
      fitnessLogFields.parse({ ...log, sets: Array(31).fill(log.sets[0]) })
    ).toThrow();
    expect(() =>
      fitnessRoutineFields.parse({ name: "أ", exerciseIds: [1, 1] })
    ).toThrow();
    expect(() =>
      fitnessCheckinFields.parse({ date: "2026-11-28", level: 11 })
    ).toThrow();
  });
  it("is a published template without starter tasks", () => {
    expect(boardTemplates).toContain("fitness");
    expect(BOARD_TEMPLATE_LABELS.fitness.title).toBe("لياقتي");
    expect(BOARD_TEMPLATE_LABELS.fitness.starterTasks).toEqual([]);
  });
});

describe("fitness assistant proposals", () => {
  const context: AssistantBoardContext = {
    template: "fitness",
    name: "لياقتي",
    sectionLabel: "جلسة التمرين",
    nullableSection: true,
    personal: false,
    fitness: true,
    meals: false,
    mealDays: [],
    taskLabels: { 11: "الأحد" },
    defaultAssigneeId: 7,
    sections: [{ id: 3, name: "جلسة قوة", archived: false }],
    members: [{ userId: 7, name: "أنا" }],
    tasks: [
      assistantAction.parse({
        taskId: 11,
        version: 2,
        title: "مشي",
        sectionId: null,
        minutes: 30,
        assigneeUserId: 7,
        dueDate: null,
      }),
    ],
    statusLabels: { todo: "ضمن الجدول" },
    priorityLabels: { normal: "عادية" },
    extra: {},
  };
  const edit = assistantAction.parse({
    taskId: 11,
    version: 2,
    title: "تمرين قوة",
    sectionId: 3,
    minutes: 40,
    assigneeUserId: 7,
    dueDate: null,
  });
  it("accepts edits to existing plan days with current versions", () => {
    expect(() => validateBoardActions([edit], context)).not.toThrow();
    expect(() =>
      validateBoardActions([{ ...edit, sectionId: null, minutes: 0 }], context)
    ).not.toThrow();
  });
  it("rejects new days, stale versions, foreign routines and extra fields", () => {
    for (const bad of [
      { ...edit, taskId: null, version: null },
      { ...edit, version: 1 },
      { ...edit, sectionId: 99 },
      { ...edit, minutes: null },
      { ...edit, minutes: 900 },
      { ...edit, assigneeUserId: 8 },
      { ...edit, description: "تفاصيل" },
      { ...edit, dueDate: "2026-12-01" },
      { ...edit, focusDate: "2026-12-01" },
      { ...edit, status: "done" as const },
      { ...edit, title: "x".repeat(81) },
    ])
      expect(() => validateBoardActions([bad], context)).toThrow();
    expect(() => validateBoardActions([edit, edit], context)).toThrow();
  });
  it("keeps minutes out of other templates and in the strict JSON schema", () => {
    expect(() =>
      validateBoardActions([edit], {
        ...context,
        template: "personal",
        fitness: false,
        personal: true,
      })
    ).toThrow();
    const schema = z.toJSONSchema(assistantPlan) as any;
    expect(schema.properties.actions.items.required).toContain("minutes");
  });
});
