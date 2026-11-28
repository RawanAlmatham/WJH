import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { getDb } from "./db";
import {
  managementBoards,
  fitnessCheckins as checkins,
  fitnessDayMarks as marks,
  fitnessExercises as exercises,
  fitnessLogs as logs,
  fitnessPlanDays as planDays,
  fitnessRoutines as routines,
} from "../drizzle/schema";
import {
  fitnessCheckinFields,
  fitnessExerciseFields,
  fitnessLogFields,
  fitnessPlanDayFields,
  fitnessRoutineFields,
  fitnessStarterLibrary,
  fitnessStarterPlan,
  fitnessWeek,
} from "../shared/fitness";
import { personalToday } from "../shared/personal";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function requireFitnessBoard(boardId: number) {
  const db = await getDb();
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [board] = await db
    .select()
    .from(managementBoards)
    .where(eq(managementBoards.id, boardId));
  if (!board || board.deletedAt || board.template !== "fitness")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "هذه ليست لوحة لياقتي",
    });
  return db;
}

/** Every query is scoped to the current member: nothing is shared. */
const own = (
  table: { boardId: any; userId: any },
  boardId: number,
  userId: number
) => and(eq(table.boardId, boardId), eq(table.userId, userId));

function notFound(message: string): never {
  throw new TRPCError({ code: "NOT_FOUND", message });
}
function future(date: string) {
  if (date > personalToday())
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "لا يمكن تسجيل نشاط ليوم لم يأتِ بعد",
    });
}

async function seed(db: Db, boardId: number, userId: number) {
  const [existing] = await db
    .select({ id: planDays.id })
    .from(planDays)
    .where(own(planDays, boardId, userId))
    .limit(1);
  if (existing) return;
  await db.transaction(async tx => {
    await tx
      .select()
      .from(managementBoards)
      .where(eq(managementBoards.id, boardId))
      .for("update");
    const [found] = await tx
      .select({ id: planDays.id })
      .from(planDays)
      .where(own(planDays, boardId, userId))
      .limit(1);
    if (found) return;
    await tx.insert(planDays).values(
      fitnessStarterPlan.map((day, weekday) => ({
        ...day,
        weekday,
        boardId,
        userId,
      }))
    );
    await tx
      .insert(exercises)
      .values(fitnessStarterLibrary.map(e => ({ ...e, boardId, userId })));
  });
}

export async function overview(boardId: number, userId: number) {
  const db = await requireFitnessBoard(boardId);
  await seed(db, boardId, userId);
  const today = personalToday();
  const week = fitnessWeek(today);
  const [days, library, sessions, history, done] = await Promise.all([
    db
      .select()
      .from(planDays)
      .where(own(planDays, boardId, userId))
      .orderBy(planDays.weekday),
    db
      .select()
      .from(exercises)
      .where(own(exercises, boardId, userId))
      .orderBy(exercises.id),
    db
      .select()
      .from(routines)
      .where(own(routines, boardId, userId))
      .orderBy(routines.id),
    db
      .select()
      .from(logs)
      .where(and(own(logs, boardId, userId), isNull(logs.deletedAt)))
      .orderBy(desc(logs.date), desc(logs.id))
      .limit(120),
    db
      .select({ date: marks.date })
      .from(marks)
      .where(and(own(marks, boardId, userId), inArray(marks.date, week))),
  ]);
  return {
    today,
    week,
    days,
    exercises: library,
    routines: sessions,
    logs: history,
    doneDates: done.map(d => d.date),
  };
}

async function checkRoutine(
  tx: Tx,
  boardId: number,
  userId: number,
  routineId: number | null
) {
  if (!routineId) return;
  const [row] = await tx
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), own(routines, boardId, userId)));
  if (!row || row.archived)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "اختر جلسة تمرين من مكتبتك",
    });
}

export async function savePlanDay(
  boardId: number,
  userId: number,
  input: z.infer<typeof fitnessPlanDayFields> & { id: number; version: number }
) {
  const db = await requireFitnessBoard(boardId);
  await db.transaction(async tx => {
    await checkRoutine(tx, boardId, userId, input.routineId);
    const result = await tx
      .update(planDays)
      .set({
        title: input.title,
        minutes: input.minutes,
        routineId: input.routineId,
        version: sql`${planDays.version}+1`,
      })
      .where(
        and(
          eq(planDays.id, input.id),
          own(planDays, boardId, userId),
          eq(planDays.version, input.version)
        )
      );
    if (!result[0].affectedRows)
      throw new TRPCError({
        code: "CONFLICT",
        message: "تغير هذا اليوم. حدّث الجدول وحاول مرة أخرى",
      });
  });
}

async function markDay(
  db: Db | Tx,
  boardId: number,
  userId: number,
  date: string
) {
  await db
    .insert(marks)
    .values({ boardId, userId, date })
    .onDuplicateKeyUpdate({ set: { date } });
}

export async function setDayDone(
  boardId: number,
  userId: number,
  input: { date: string; done: boolean }
) {
  const db = await requireFitnessBoard(boardId);
  if (input.done) {
    future(input.date);
    await markDay(db, boardId, userId, input.date);
  } else
    await db
      .delete(marks)
      .where(and(own(marks, boardId, userId), eq(marks.date, input.date)));
}

export async function saveLog(
  boardId: number,
  userId: number,
  input: z.infer<typeof fitnessLogFields> & { id?: number; version?: number }
) {
  const db = await requireFitnessBoard(boardId);
  future(input.date);
  return db.transaction(async tx => {
    await checkRoutine(tx, boardId, userId, input.routineId);
    const exerciseIds = input.sets
      .map(s => s.exerciseId)
      .filter((v): v is number => v !== null);
    if (exerciseIds.length) {
      const found = await tx
        .select({ id: exercises.id })
        .from(exercises)
        .where(
          and(
            own(exercises, boardId, userId),
            inArray(exercises.id, exerciseIds)
          )
        );
      if (found.length !== new Set(exerciseIds).size)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "أحد التمارين غير متاح في مكتبتك",
        });
    }
    const { id, version, ...fields } = input;
    let logId = id;
    if (!id) {
      const result = await tx
        .insert(logs)
        .values({ ...fields, boardId, userId });
      logId = Number(result[0].insertId);
    } else {
      const result = await tx
        .update(logs)
        .set({ ...fields, version: sql`${logs.version}+1` })
        .where(
          and(
            eq(logs.id, id),
            own(logs, boardId, userId),
            isNull(logs.deletedAt),
            eq(logs.version, version ?? 0)
          )
        );
      if (!result[0].affectedRows)
        throw new TRPCError({
          code: "CONFLICT",
          message: "تغير هذا السجل. حدّث الصفحة وحاول مرة أخرى",
        });
    }
    await markDay(tx, boardId, userId, input.date);
    return { id: logId! };
  });
}

/** Soft delete: the log leaves the history but is never erased silently. */
export async function removeLog(
  boardId: number,
  userId: number,
  input: { id: number; version: number }
) {
  const db = await requireFitnessBoard(boardId);
  const result = await db
    .update(logs)
    .set({ deletedAt: new Date(), version: sql`${logs.version}+1` })
    .where(
      and(
        eq(logs.id, input.id),
        own(logs, boardId, userId),
        isNull(logs.deletedAt),
        eq(logs.version, input.version)
      )
    );
  if (!result[0].affectedRows)
    throw new TRPCError({
      code: "CONFLICT",
      message: "تغير هذا السجل. حدّث الصفحة وحاول مرة أخرى",
    });
}

export async function saveExercise(
  boardId: number,
  userId: number,
  input: z.infer<typeof fitnessExerciseFields> & { id?: number }
) {
  const db = await requireFitnessBoard(boardId);
  const { id, ...fields } = input;
  if (!id) {
    const result = await db
      .insert(exercises)
      .values({ ...fields, boardId, userId });
    return { id: Number(result[0].insertId) };
  }
  const result = await db
    .update(exercises)
    .set(fields)
    .where(and(eq(exercises.id, id), own(exercises, boardId, userId)));
  if (!result[0].affectedRows) notFound("التمرين غير متاح");
  return { id };
}

export async function archiveExercise(
  boardId: number,
  userId: number,
  input: { id: number; archived: boolean }
) {
  const db = await requireFitnessBoard(boardId);
  const result = await db
    .update(exercises)
    .set({ archived: input.archived })
    .where(and(eq(exercises.id, input.id), own(exercises, boardId, userId)));
  if (!result[0].affectedRows) notFound("التمرين غير متاح");
}

export async function saveRoutine(
  boardId: number,
  userId: number,
  input: z.infer<typeof fitnessRoutineFields> & {
    id?: number;
    version?: number;
  }
) {
  const db = await requireFitnessBoard(boardId);
  return db.transaction(async tx => {
    if (input.exerciseIds.length) {
      const found = await tx
        .select({ id: exercises.id })
        .from(exercises)
        .where(
          and(
            own(exercises, boardId, userId),
            eq(exercises.archived, false),
            inArray(exercises.id, input.exerciseIds)
          )
        );
      if (found.length !== input.exerciseIds.length)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "اختر تمارين متاحة من مكتبتك",
        });
    }
    const { id, version, ...fields } = input;
    if (!id) {
      const result = await tx
        .insert(routines)
        .values({ ...fields, boardId, userId });
      return { id: Number(result[0].insertId) };
    }
    const result = await tx
      .update(routines)
      .set({ ...fields, version: sql`${routines.version}+1` })
      .where(
        and(
          eq(routines.id, id),
          own(routines, boardId, userId),
          eq(routines.archived, false),
          eq(routines.version, version ?? 0)
        )
      );
    if (!result[0].affectedRows)
      throw new TRPCError({
        code: "CONFLICT",
        message: "تغيرت الجلسة. حدّث الصفحة وحاول مرة أخرى",
      });
    return { id };
  });
}

/** Archiving keeps past logs intact and frees the days that used it. */
export async function archiveRoutine(
  boardId: number,
  userId: number,
  input: { id: number; version: number }
) {
  const db = await requireFitnessBoard(boardId);
  await db.transaction(async tx => {
    const result = await tx
      .update(routines)
      .set({ archived: true, version: sql`${routines.version}+1` })
      .where(
        and(
          eq(routines.id, input.id),
          own(routines, boardId, userId),
          eq(routines.version, input.version)
        )
      );
    if (!result[0].affectedRows)
      throw new TRPCError({
        code: "CONFLICT",
        message: "تغيرت الجلسة. حدّث الصفحة وحاول مرة أخرى",
      });
    await tx
      .update(planDays)
      .set({ routineId: null, version: sql`${planDays.version}+1` })
      .where(
        and(own(planDays, boardId, userId), eq(planDays.routineId, input.id))
      );
  });
}

/* Check-ins are private health notes: their own query, never part of the
   overview or the assistant context, and the owner can erase them. */
export async function listCheckins(boardId: number, userId: number) {
  const db = await requireFitnessBoard(boardId);
  return db
    .select()
    .from(checkins)
    .where(own(checkins, boardId, userId))
    .orderBy(desc(checkins.date), desc(checkins.id))
    .limit(60);
}

export async function saveCheckin(
  boardId: number,
  userId: number,
  input: z.infer<typeof fitnessCheckinFields>
) {
  const db = await requireFitnessBoard(boardId);
  future(input.date);
  await db.insert(checkins).values({ ...input, boardId, userId });
}

export async function removeCheckin(
  boardId: number,
  userId: number,
  id: number
) {
  const db = await requireFitnessBoard(boardId);
  const result = await db
    .delete(checkins)
    .where(and(eq(checkins.id, id), own(checkins, boardId, userId)));
  if (!result[0].affectedRows) notFound("الملاحظة غير متاحة");
}
