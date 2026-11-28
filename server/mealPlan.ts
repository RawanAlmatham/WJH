import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { getDb } from "./db";
import {
  managementBoards,
  mealPlanEntries as entries,
} from "../drizzle/schema";
import {
  addDays,
  copyPlan,
  mealEntrySave,
  mealWeek,
  recentMealTitles,
  type MealSlot,
} from "../shared/mealPlan";
import { personalToday } from "../shared/personal";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function requireMealBoard(boardId: number) {
  const db = await getDb();
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [board] = await db
    .select()
    .from(managementBoards)
    .where(eq(managementBoards.id, boardId));
  if (!board || board.deletedAt || board.template !== "meal_plan")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "هذه ليست لوحة جدول الأكل",
    });
  return db;
}

const conflict = () =>
  new TRPCError({
    code: "CONFLICT",
    message: "عدّل أحد الأعضاء هذه الوجبة. حدّث الجدول وحاول مرة أخرى",
  });

export async function listRange(boardId: number, dates: string[]) {
  const db = await requireMealBoard(boardId);
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.boardId, boardId), inArray(entries.date, dates)))
    .orderBy(entries.date, entries.id);
}

/** The week containing `date` (today by default) plus recent meal names. */
export async function overview(boardId: number, date?: string) {
  const db = await requireMealBoard(boardId);
  const today = personalToday();
  const week = mealWeek(date ?? today);
  const [rows, recent] = await Promise.all([
    listRange(boardId, week),
    db
      .select({ id: entries.id, title: entries.title, date: entries.date })
      .from(entries)
      .where(
        and(
          eq(entries.boardId, boardId),
          gte(entries.date, addDays(today, -90)),
          sql`${entries.title} <> ''`
        )
      )
      .orderBy(desc(entries.date), desc(entries.id))
      .limit(400),
  ]);
  return { today, week, entries: rows, recentTitles: recentMealTitles(recent) };
}

/**
 * Saves one cell. A first save inserts (version=null); later saves must name
 * the version they started from, so a partner's newer edit is never lost.
 */
export async function saveCell(
  db: Db | Tx,
  boardId: number,
  userId: number,
  input: z.infer<typeof mealEntrySave>
) {
  const { version, ...cell } = input;
  if (version === null) {
    try {
      const result = await db
        .insert(entries)
        .values({ ...cell, boardId, updatedBy: userId });
      return { id: Number(result[0].insertId), version: 1 };
    } catch (error: any) {
      if (
        error?.code === "ER_DUP_ENTRY" ||
        error?.cause?.code === "ER_DUP_ENTRY"
      )
        throw conflict();
      throw error;
    }
  }
  const result = await db
    .update(entries)
    .set({
      title: cell.title,
      note: cell.note,
      updatedBy: userId,
      version: sql`${entries.version}+1`,
    })
    .where(
      and(
        eq(entries.boardId, boardId),
        eq(entries.date, cell.date),
        eq(entries.slot, cell.slot),
        eq(entries.version, version)
      )
    );
  if (!result[0].affectedRows) throw conflict();
  const [row] = await db
    .select({ id: entries.id, version: entries.version })
    .from(entries)
    .where(
      and(
        eq(entries.boardId, boardId),
        eq(entries.date, cell.date),
        eq(entries.slot, cell.slot)
      )
    );
  return row;
}

export async function saveEntry(
  boardId: number,
  userId: number,
  input: z.infer<typeof mealEntrySave>
) {
  const db = await requireMealBoard(boardId);
  return saveCell(db, boardId, userId, input);
}

/** Fills the empty cells of week `to` from week `from`. Never overwrites. */
export async function copyWeek(
  boardId: number,
  userId: number,
  input: { from: string; to: string }
) {
  const db = await requireMealBoard(boardId);
  const sourceWeek = mealWeek(input.from);
  const targetWeek = mealWeek(input.to);
  return db.transaction(async tx => {
    await tx
      .select({ id: managementBoards.id })
      .from(managementBoards)
      .where(eq(managementBoards.id, boardId))
      .for("update");
    const range = (week: string[]) =>
      tx
        .select()
        .from(entries)
        .where(and(eq(entries.boardId, boardId), inArray(entries.date, week)))
        .for("update");
    const [source, target] = await Promise.all([
      range(sourceWeek),
      range(targetWeek),
    ]);
    const cells = (rows: typeof source) =>
      rows.map(r => ({ ...r, slot: r.slot as MealSlot }));
    const copies = copyPlan(
      cells(source),
      sourceWeek,
      cells(target),
      targetWeek
    );
    for (const cell of copies) {
      const existing = target.find(
        r => r.date === cell.date && r.slot === cell.slot
      );
      await saveCell(tx, boardId, userId, {
        date: cell.date,
        slot: cell.slot,
        title: cell.title,
        note: cell.note,
        version: existing?.version ?? null,
      });
    }
    return { copied: copies.length };
  });
}
