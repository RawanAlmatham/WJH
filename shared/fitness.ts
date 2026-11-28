import { z } from "zod";
import { personalDate, personalToday } from "./personal";

/** Sunday-first week, matching the Saudi calendar week. */
export const fitnessDays = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
] as const;

export const FITNESS_MAX_MINUTES = 600;

/** Generic, editable starting plan. Not a program or a prescription. */
export const fitnessStarterPlan: Array<{ title: string; minutes: number }> = [
  { title: "مشي", minutes: 30 },
  { title: "تمرين قوة", minutes: 30 },
  { title: "راحة", minutes: 0 },
  { title: "مشي", minutes: 30 },
  { title: "تمارين مرونة", minutes: 20 },
  { title: "راحة", minutes: 0 },
  { title: "نشاط من اختيارك", minutes: 30 },
];

export const fitnessStarterLibrary: Array<{ name: string; category: string }> =
  [
    { name: "مشي", category: "نشاط يومي" },
    { name: "قرفصاء بوزن الجسم", category: "قوة · وزن الجسم" },
    { name: "تمرين بالدمبل", category: "قوة · أوزان حرة" },
    { name: "تمارين إطالة", category: "مرونة" },
  ];

export function fitnessWeekday(date: string) {
  return new Date(date + "T12:00:00Z").getUTCDay();
}

export function addDays(date: string, days: number) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** The seven dates (Sunday → Saturday) of the week containing `today`. */
export function fitnessWeek(today = personalToday()) {
  const start = addDays(today, -fitnessWeekday(today));
  return fitnessDays.map((_, i) => addDays(start, i));
}

const title = z.string().trim().min(1).max(80);
const minutes = z.number().int().min(0).max(FITNESS_MAX_MINUTES);
const id = z.number().int().positive();

/** Only http(s) links are stored, so a saved link can never run script. */
export const fitnessUrl = z
  .string()
  .trim()
  .max(500)
  .refine(value => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }, "أدخل رابطًا يبدأ بـ https://");

export const fitnessPlanDayFields = z.object({
  title,
  minutes,
  routineId: id.nullable(),
});

export const fitnessSetFields = z.object({
  exerciseId: id.nullable(),
  name: title,
  weightKg: z
    .number()
    .min(0)
    .max(500)
    .transform(v => Math.round(v * 100) / 100)
    .nullable(),
  reps: z.number().int().min(0).max(200).nullable(),
  done: z.boolean(),
});

export const fitnessLogFields = z.object({
  date: personalDate,
  title,
  minutes,
  note: z.string().trim().max(500).default(""),
  routineId: id.nullable(),
  sets: z.array(fitnessSetFields).max(30).default([]),
});

export const fitnessExerciseFields = z.object({
  name: title,
  category: z.string().trim().max(60).default(""),
  url: fitnessUrl.nullable(),
});

export const fitnessRoutineFields = z.object({
  name: title,
  exerciseIds: z
    .array(id)
    .max(20)
    .refine(ids => new Set(ids).size === ids.length, "تكرر التمرين في الجلسة"),
});

/** Optional, private feeling/discomfort note. Never shared or analysed. */
export const fitnessCheckinFields = z.object({
  date: personalDate,
  area: z.string().trim().max(60).default(""),
  level: z.number().int().min(0).max(10),
  note: z.string().trim().max(500).default(""),
});

export function fitnessSummary(
  logs: Array<{ date: string; minutes: number }>,
  doneDates: string[],
  week: string[]
) {
  const inWeek = logs.filter(l => week.includes(l.date));
  return {
    sessions: inWeek.length,
    minutes: inWeek.reduce((sum, l) => sum + l.minutes, 0),
    doneDays: week.filter(d => doneDates.includes(d)).length,
  };
}

/** Last recorded weight/reps per exercise, used to prefill the next session. */
export function lastSets<
  T extends {
    date: string;
    id: number;
    sets: Array<{
      exerciseId: number | null;
      name: string;
      weightKg: number | null;
      reps: number | null;
    }>;
  },
>(logs: T[]) {
  const result = new Map<
    string,
    { weightKg: number | null; reps: number | null }
  >();
  const ordered = [...logs].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id - a.id
  );
  for (const log of ordered)
    for (const set of log.sets) {
      const key = set.exerciseId ? `id:${set.exerciseId}` : `name:${set.name}`;
      if (!result.has(key))
        result.set(key, { weightKg: set.weightKg, reps: set.reps });
    }
  return result;
}
