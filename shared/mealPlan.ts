import { z } from "zod";
import { personalDate, personalToday } from "./personal";
import {
  addDays,
  fitnessDays,
  fitnessUrl,
  fitnessWeek,
  fitnessWeekday,
} from "./fitness";

/** Sunday-first week, matching the Saudi calendar week. */
export const mealDays = fitnessDays;

export const mealSlots = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealSlot = (typeof mealSlots)[number];

export const mealSlotLabels: Record<MealSlot, string> = {
  breakfast: "الفطور",
  lunch: "الغداء",
  dinner: "العشاء",
  snack: "وجبة خفيفة",
};

export const MEAL_TITLE_MAX = 120;
export const MEAL_NOTE_MAX = 300;
export const MEAL_TITLE_EN_MAX = 160;
export const MEAL_NOTE_EN_MAX = 400;

export const mealDaysEn = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const mealSlotLabelsEn: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

/** What the English translation is made from; a change makes it stale. */
export const mealSource = (cell: { title: string; note: string }) =>
  cell.title.trim() + "\n" + cell.note.trim();
/** English is shown only while it still matches the Arabic it came from. */
export const mealEnglishReady = (cell: {
  title: string;
  note: string;
  translatedFrom: string | null;
}) => cell.translatedFrom === mealSource(cell);
export const mealNeedsEnglish = (cell: {
  title: string;
  note: string;
  translatedFrom: string | null;
}) => Boolean(cell.title.trim() || cell.note.trim()) && !mealEnglishReady(cell);
/** The assistant plans this week and the next one only. */
export const MEAL_ASSISTANT_DAYS = 14;

/** The assistant sees slots as numbered "sections" (1-based). */
export const mealSlotId = (slot: MealSlot) => mealSlots.indexOf(slot) + 1;
export const mealSlotFromId = (id: number | null): MealSlot | null =>
  id && id >= 1 && id <= mealSlots.length ? mealSlots[id - 1] : null;

export { addDays };
export const mealWeekday = fitnessWeekday;

/** The seven dates (Sunday → Saturday) of the week containing `date`. */
export function mealWeek(date = personalToday()) {
  return fitnessWeek(date);
}

export const mealEntryFields = z.object({
  date: personalDate,
  slot: z.enum(mealSlots),
  /** Empty title and note clear the cell. */
  title: z.string().trim().max(MEAL_TITLE_MAX).default(""),
  note: z.string().trim().max(MEAL_NOTE_MAX).default(""),
  /** Optional recipe link (http/https only). */
  recipeUrl: fitnessUrl.nullable().default(null),
});

export const mealEnglishFields = z.object({
  titleEn: z.string().trim().max(MEAL_TITLE_EN_MAX),
  noteEn: z.string().trim().max(MEAL_NOTE_EN_MAX),
});

export const mealEntrySave = mealEntryFields.extend({
  /** null when the cell has never been saved. */
  version: z.number().int().positive().nullable(),
  /** Typed by the member; omitted ⇒ translated automatically. */
  english: mealEnglishFields.nullable().default(null),
});

export const mealPdfLanguages = ["ar", "en", "both"] as const;
export type MealPdfLanguage = (typeof mealPdfLanguages)[number];

export const mealCopyWeek = z
  .object({ from: personalDate, to: personalDate })
  .refine(
    v => mealWeek(v.from)[0] !== mealWeek(v.to)[0],
    "اختر أسبوعين مختلفين"
  );

export type MealCell = {
  date: string;
  slot: MealSlot;
  title: string;
  note: string;
  titleEn?: string;
  noteEn?: string;
  translatedFrom?: string | null;
  recipeUrl?: string | null;
};

/** Cells of `source` week that can fill empty cells of the target week. */
export function copyPlan(
  source: MealCell[],
  sourceWeek: string[],
  target: MealCell[],
  targetWeek: string[]
) {
  const taken = new Set(
    target.filter(c => c.title.trim()).map(c => `${c.date}|${c.slot}`)
  );
  return source
    .filter(c => c.title.trim())
    .map(c => ({
      ...c,
      date: targetWeek[sourceWeek.indexOf(c.date)],
    }))
    .filter(c => c.date && !taken.has(`${c.date}|${c.slot}`));
}

/** Distinct, most-recent-first meal names for quick re-use. */
export function recentMealTitles(
  rows: Array<{ title: string; date: string; id: number }>,
  limit = 40
) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const row of [...rows].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id - a.id
  )) {
    const title = row.title.trim();
    if (!title || seen.has(title)) continue;
    seen.add(title);
    result.push(title);
    if (result.length >= limit) break;
  }
  return result;
}

export const MEAL_SHOPPING_MAX = 80;

export const mealShoppingItemFields = z.object({
  name: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().max(160).default(""),
  quantity: z.string().trim().max(60).default(""),
  quantityEn: z.string().trim().max(60).default(""),
});

/** What the model must return when building a week's shopping list. */
export const mealShoppingPlan = z.object({
  items: z.array(mealShoppingItemFields).max(MEAL_SHOPPING_MAX),
});

/** What the model must return when translating meal cells. */
export const mealTranslation = z.object({
  items: z.array(
    z.object({
      id: z.number().int(),
      titleEn: z.string().max(MEAL_TITLE_EN_MAX),
      noteEn: z.string().max(MEAL_NOTE_EN_MAX),
    })
  ),
});

/** Keeps a ticked item ticked when the list is regenerated. */
export const shoppingKey = (name: string) =>
  name
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[ًٌٍَُِّْـ]/g, "");
