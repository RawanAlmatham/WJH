import { z } from "zod";
import { personalDate, personalToday } from "./personal";
import { addDays, fitnessDays, fitnessWeek, fitnessWeekday } from "./fitness";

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
});

export const mealEntrySave = mealEntryFields.extend({
  /** null when the cell has never been saved. */
  version: z.number().int().positive().nullable(),
});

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
