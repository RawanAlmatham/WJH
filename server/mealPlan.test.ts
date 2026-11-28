import { describe, expect, it } from "vitest";
import {
  copyPlan,
  mealEnglishReady,
  mealNeedsEnglish,
  mealShoppingPlan,
  mealSource,
  mealTranslation,
  shoppingKey,
  mealCopyWeek,
  mealEntrySave,
  mealSlotFromId,
  mealSlotId,
  mealWeek,
  recentMealTitles,
  type MealCell,
} from "../shared/mealPlan";
import { z } from "zod";
import { mealPlanPrintHtml, shoppingPrintHtml } from "../shared/mealPlanPrint";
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

describe("meal plan English, recipe links and shopping", () => {
  it("accepts only http(s) recipe links and optional typed English", () => {
    const base = {
      date: "2026-11-26",
      slot: "lunch",
      title: "كبسة",
      version: null,
    };
    expect(mealEntrySave.parse(base)).toMatchObject({
      recipeUrl: null,
      english: null,
    });
    expect(
      mealEntrySave.parse({ ...base, recipeUrl: "https://example.com/r" })
        .recipeUrl
    ).toBe("https://example.com/r");
    for (const url of ["javascript:alert(1)", "data:text/html,x", "not a url"])
      expect(mealEntrySave.safeParse({ ...base, recipeUrl: url }).success).toBe(
        false
      );
    expect(
      mealEntrySave.safeParse({
        ...base,
        english: { titleEn: "x".repeat(161), noteEn: "" },
      }).success
    ).toBe(false);
  });

  it("treats English as stale once the Arabic changes", () => {
    const cell = { title: "كبسة", note: "حار", translatedFrom: null };
    expect(mealNeedsEnglish(cell)).toBe(true);
    const done = { ...cell, translatedFrom: mealSource(cell) };
    expect(mealEnglishReady(done)).toBe(true);
    expect(mealNeedsEnglish(done)).toBe(false);
    expect(mealNeedsEnglish({ ...done, title: "مندي" })).toBe(true);
    expect(
      mealNeedsEnglish({ title: "", note: "", translatedFrom: null })
    ).toBe(false);
  });

  it("keeps the model replies in the strict JSON schema", () => {
    for (const schema of [mealTranslation, mealShoppingPlan]) {
      const json = z.toJSONSchema(schema) as any;
      const item = json.properties.items.items;
      expect(Object.keys(item.properties).sort()).toEqual(
        [...item.required].sort()
      );
    }
  });

  it("matches shopping items regardless of spacing and diacritics", () => {
    expect(shoppingKey("  طَمَاطِم   كرزي ")).toBe(shoppingKey("طماطم كرزي"));
  });

  it("copies English and recipe links with the cell", () => {
    const from = mealWeek("2026-11-15");
    const to = mealWeek("2026-11-22");
    const cell: MealCell = {
      date: from[2],
      slot: "dinner",
      title: "شوربة",
      note: "",
      titleEn: "Soup",
      noteEn: "",
      translatedFrom: mealSource({ title: "شوربة", note: "" }),
      recipeUrl: "https://example.com/soup",
    };
    expect(copyPlan([cell], from, [], to)).toEqual([{ ...cell, date: to[2] }]);
  });
});

describe("meal plan PDF languages", () => {
  const week = mealWeek("2026-11-26");
  const ready = (title: string, titleEn: string): MealCell => ({
    date: week[0],
    slot: "lunch",
    title,
    note: "",
    titleEn,
    noteEn: "",
    translatedFrom: mealSource({ title, note: "" }),
    recipeUrl: "https://example.com/r?a=1&b=2",
  });
  const base = {
    boardName: "بيت",
    mode: "week" as const,
    week,
    generatedOn: "2026-11-28",
  };
  it("renders English left to right with English labels", () => {
    const html = mealPlanPrintHtml({
      ...base,
      language: "en",
      entries: [
        ready("كبسة", "Kabsa"),
        { date: week[1], slot: "dinner", title: "جريش", note: "" },
      ],
    });
    expect(html).toContain('dir="ltr"');
    expect(html).toContain("Weekly Meal Plan");
    expect(html).toContain("Breakfast");
    expect(html).toContain("Sunday");
    expect(html).toContain("Kabsa");
    // Not translated yet: the Arabic is shown rather than nothing.
    expect(html).toContain("جريش");
    expect(html).toContain('href="https://example.com/r?a=1&amp;b=2"');
    expect(html).toContain(">Recipe<");
  });
  it("renders both languages in one cell", () => {
    const html = mealPlanPrintHtml({
      ...base,
      language: "both",
      entries: [ready("كبسة", "Kabsa")],
    });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("كبسة");
    expect(html).toContain("Kabsa");
    expect(html).toContain("الغداء");
    expect(html).toContain("Lunch");
    const pending = mealPlanPrintHtml({
      ...base,
      language: "both",
      entries: [{ date: week[1], slot: "dinner", title: "جريش", note: "" }],
    });
    expect(pending.match(/جريش/g)).toHaveLength(1);
  });
  it("never writes a non-http recipe link", () => {
    const html = mealPlanPrintHtml({
      ...base,
      entries: [
        { ...ready("كبسة", "Kabsa"), recipeUrl: "javascript:alert(1)" },
      ],
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("الوصفة");
  });
  it("prints the shopping list as an escaped checklist", () => {
    const items = [
      {
        name: "رز <b>",
        nameEn: "Rice",
        quantity: "2 كيلو",
        quantityEn: "2 kg",
        checked: false,
      },
      { name: "بصل", nameEn: "", quantity: "", checked: true },
    ];
    const ar = shoppingPrintHtml({
      boardName: "بيت",
      week,
      items,
      generatedOn: "2026-11-28",
    });
    expect(ar).toContain("قائمة المقاضي");
    expect(ar).toContain("رز &lt;b&gt;");
    expect(ar).toContain("2 كيلو");
    expect(ar).toContain('class="done"');
    const en = shoppingPrintHtml({
      boardName: "بيت",
      week,
      items,
      generatedOn: "2026-11-28",
      language: "en",
    });
    expect(en).toContain("Shopping List");
    expect(en).toContain("Rice");
    expect(en).toContain("2 kg");
    // Falls back to Arabic when an item has no English yet.
    expect(en).toContain("بصل");
  });
});
