import { describe, expect, it } from "vitest";
import {
  copyPlan,
  mealCopyWeek,
  mealEntrySave,
  mealSlotFromId,
  mealSlotId,
  mealWeek,
  recentMealTitles,
  type MealCell,
} from "../shared/mealPlan";
import { mealPlanPrintHtml } from "../shared/mealPlanPrint";
import { assistantAction } from "../shared/assistant";
import {
  mealAssistantDates,
  validateBoardActions,
  type AssistantBoardContext,
} from "./assistantBoard";
import {
  BOARD_TEMPLATE_LABELS,
  boardTemplates,
} from "../shared/boardTemplates";

describe("meal plan week and cells", () => {
  it("builds a Sunday-first week and a two-week assistant window", () => {
    expect(mealWeek("2026-11-26")).toEqual([
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
    ]);
    const window = mealAssistantDates("2026-11-26");
    expect(window).toHaveLength(14);
    expect(window[0]).toBe("2026-11-22");
    expect(window[13]).toBe("2026-12-05");
  });

  it("maps slots to assistant section ids and back", () => {
    expect(mealSlotId("breakfast")).toBe(1);
    expect(mealSlotId("snack")).toBe(4);
    expect(mealSlotFromId(3)).toBe("dinner");
    expect(mealSlotFromId(0)).toBeNull();
    expect(mealSlotFromId(5)).toBeNull();
    expect(mealSlotFromId(null)).toBeNull();
  });

  it("bounds cell input and rejects unknown slots", () => {
    const ok = {
      date: "2026-11-26",
      slot: "lunch",
      title: "  كبسة  ",
      note: "",
      version: null,
    };
    expect(mealEntrySave.parse(ok).title).toBe("كبسة");
    for (const bad of [
      { ...ok, slot: "brunch" },
      { ...ok, date: "2026-02-30" },
      { ...ok, title: "x".repeat(121) },
      { ...ok, note: "x".repeat(301) },
      { ...ok, version: 0 },
    ])
      expect(mealEntrySave.safeParse(bad).success).toBe(false);
    expect(
      mealCopyWeek.safeParse({ from: "2026-11-22", to: "2026-11-25" }).success
    ).toBe(false);
  });

  it("copies a week into empty cells only, on the same weekday", () => {
    const from = mealWeek("2026-11-15");
    const to = mealWeek("2026-11-22");
    const source: MealCell[] = [
      { date: from[0], slot: "lunch", title: "مرق", note: "خضار" },
      { date: from[1], slot: "dinner", title: "شوربة", note: "" },
      { date: from[2], slot: "breakfast", title: "", note: "" },
    ];
    const target: MealCell[] = [
      { date: to[1], slot: "dinner", title: "بيتزا", note: "" },
    ];
    expect(copyPlan(source, from, target, to)).toEqual([
      { date: to[0], slot: "lunch", title: "مرق", note: "خضار" },
    ]);
  });

  it("lists recent meal names once, newest first", () => {
    expect(
      recentMealTitles([
        { id: 1, date: "2026-11-20", title: "مرق" },
        { id: 2, date: "2026-11-22", title: "كبسة" },
        { id: 3, date: "2026-11-21", title: "مرق " },
        { id: 4, date: "2026-11-23", title: "" },
      ])
    ).toEqual(["كبسة", "مرق"]);
  });

  it("is a published template without starter tasks", () => {
    expect(boardTemplates).toContain("meal_plan");
    expect(BOARD_TEMPLATE_LABELS.meal_plan.title).toBe("جدول الأكل");
    expect(BOARD_TEMPLATE_LABELS.meal_plan.starterTasks).toEqual([]);
  });
});

describe("meal plan PDF page", () => {
  const week = mealWeek("2026-11-26");
  const entries: MealCell[] = [
    { date: week[4], slot: "lunch", title: "<b>كبسة</b>", note: "سطر\nثاني" },
    { date: week[0], slot: "breakfast", title: "فول", note: "" },
  ];
  it("renders the week as an escaped A4 landscape RTL table", () => {
    const html = mealPlanPrintHtml({
      boardName: "بيت <script>",
      mode: "week",
      week,
      entries,
      generatedOn: "2026-11-28",
    });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("size: A4 landscape");
    expect(html).toContain("جدول الأكل الأسبوعي");
    expect(html).toContain("&lt;b&gt;كبسة&lt;/b&gt;");
    expect(html).toContain("سطر<br>ثاني");
    expect(html).not.toContain("<script>");
    expect(html.match(/<tr>/g)).toHaveLength(8);
  });
  it("renders one day as portrait cards", () => {
    const html = mealPlanPrintHtml({
      boardName: "بيت",
      mode: "day",
      week,
      date: week[0],
      entries,
      generatedOn: "2026-11-28",
    });
    expect(html).toContain("جدول الأكل اليومي");
    expect(html).toContain("size: A4 portrait");
    expect(html).toContain("فول");
    expect(html).not.toContain("كبسة");
    expect(html.match(/class="meal"/g)).toHaveLength(4);
  });
});

describe("meal plan assistant proposals", () => {
  const dates = mealAssistantDates("2026-11-26");
  const context: AssistantBoardContext = {
    template: "meal_plan",
    name: "أكل البيت",
    sectionLabel: "الوجبة",
    nullableSection: false,
    personal: false,
    fitness: false,
    meals: true,
    mealDays: dates.map(date => ({ date, day: "" })),
    taskLabels: { 21: "الخميس · الغداء" },
    defaultAssigneeId: null,
    sections: [1, 2, 3, 4].map(id => ({
      id,
      name: String(id),
      archived: false,
    })),
    members: [],
    tasks: [
      assistantAction.parse({
        taskId: 21,
        version: 3,
        title: "كبسة",
        sectionId: 2,
        assigneeUserId: null,
        dueDate: dates[4],
      }),
    ],
    statusLabels: { todo: "ضمن الجدول" },
    priorityLabels: { normal: "عادية" },
    extra: {},
  };
  const create = assistantAction.parse({
    taskId: null,
    version: null,
    title: "شوربة عدس",
    sectionId: 3,
    assigneeUserId: null,
    dueDate: dates[5],
  });
  const edit = { ...context.tasks[0], title: "مندي" };

  it("accepts new cells in the window and edits with current versions", () => {
    expect(() => validateBoardActions([create, edit], context)).not.toThrow();
    expect(() =>
      validateBoardActions([{ ...create, dueDate: dates[13] }], context)
    ).not.toThrow();
  });

  it("rejects taken cells, moved edits, out-of-window dates and extra fields", () => {
    for (const bad of [
      { ...create, dueDate: dates[4], sectionId: 2 },
      { ...create, dueDate: "2027-01-01" },
      { ...create, dueDate: null },
      { ...create, sectionId: 9 },
      { ...create, assigneeUserId: 7 },
      { ...create, description: "تفاصيل" },
      { ...create, minutes: 30 },
      { ...create, focusDate: dates[0] },
      { ...create, status: "done" as const },
      { ...create, title: "x".repeat(121) },
      { ...edit, version: 1 },
      { ...edit, sectionId: 1 },
      { ...edit, dueDate: dates[5] },
    ])
      expect(() => validateBoardActions([bad], context)).toThrow();
    expect(() => validateBoardActions([create, create], context)).toThrow();
  });
});
