import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { getDb } from "./db";
import {
  managementBoards,
  mealPlanEntries as entries,
  mealShoppingItems as shopping,
} from "../drizzle/schema";
import {
  addDays,
  copyPlan,
  mealEnglishReady,
  mealEntrySave,
  mealNeedsEnglish,
  mealShoppingItemFields,
  mealShoppingPlan,
  mealSlotLabelsEn,
  mealSource,
  mealTranslation,
  mealWeek,
  recentMealTitles,
  shoppingKey,
  type MealSlot,
} from "../shared/mealPlan";
import { groqJson } from "./assistant";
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
  const { version, english, ...cell } = input;
  const fields = {
    title: cell.title,
    note: cell.note,
    recipeUrl: cell.recipeUrl || null,
    // Typed English is kept as is; otherwise the cell waits for automatic
    // translation because `translatedFrom` no longer matches the Arabic.
    ...(english ? { ...english, translatedFrom: mealSource(cell) } : {}),
    updatedBy: userId,
  };
  if (version === null) {
    try {
      const result = await db
        .insert(entries)
        .values({ ...fields, date: cell.date, slot: cell.slot, boardId });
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
    .set({ ...fields, version: sql`${entries.version}+1` })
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
        recipeUrl: cell.recipeUrl ?? null,
        english: mealEnglishReady({
          title: cell.title,
          note: cell.note,
          translatedFrom: cell.translatedFrom ?? null,
        })
          ? { titleEn: cell.titleEn ?? "", noteEn: cell.noteEn ?? "" }
          : null,
        version: existing?.version ?? null,
      });
    }
    return { copied: copies.length };
  });
}

/**
 * Fills in English for the week's cells whose Arabic changed, with the
 * requesting member's own Groq key. Never bumps `version`, and skips a cell
 * whose Arabic changed again while the translation was running.
 */
export async function translateWeek(
  boardId: number,
  userId: number,
  date: string
) {
  const rows = (await listRange(boardId, mealWeek(date))).filter(
    mealNeedsEnglish
  );
  if (!rows.length) return { translated: 0 };
  const result = await groqJson(
    userId,
    "wijha_meal_translation",
    mealTranslation,
    "Translate Arabic household meal-plan entries into short, natural English. titleEn is the dish name in English; for well-known Arabic or Saudi dishes use the common English spelling (e.g. Kabsa, Jareesh, Margoog) and add a brief plain description in parentheses only when the name alone would be unclear. noteEn translates the note, or is empty when the note is empty. Text that is already English stays as is. Return exactly one item for every input id.",
    rows.map(r => ({
      id: r.id,
      meal: mealSlotLabelsEn[r.slot as MealSlot],
      title: r.title,
      note: r.note,
    }))
  );
  const db = await requireMealBoard(boardId);
  let translated = 0;
  for (const row of rows) {
    const item = result.items.find(i => i.id === row.id);
    if (!item) continue;
    const update = await db
      .update(entries)
      .set({
        titleEn: item.titleEn.trim(),
        noteEn: row.note ? item.noteEn.trim() : "",
        translatedFrom: mealSource(row),
        updatedAt: row.updatedAt,
      })
      .where(
        and(
          eq(entries.id, row.id),
          eq(entries.boardId, boardId),
          eq(entries.title, row.title),
          eq(entries.note, row.note)
        )
      );
    translated += update[0].affectedRows ? 1 : 0;
  }
  return { translated };
}

export async function listShopping(boardId: number, date: string) {
  const db = await requireMealBoard(boardId);
  return db
    .select()
    .from(shopping)
    .where(
      and(
        eq(shopping.boardId, boardId),
        eq(shopping.weekStart, mealWeek(date)[0])
      )
    )
    .orderBy(shopping.checked, shopping.id);
}

/**
 * Builds the week's shopping list from its meals. Replaces earlier generated
 * lines, keeps members' own lines, and keeps ticked lines ticked.
 */
export async function generateShopping(
  boardId: number,
  userId: number,
  date: string
) {
  const week = mealWeek(date);
  const meals = (await listRange(boardId, week)).filter(r => r.title.trim());
  if (!meals.length)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "أضف أكلات لهذا الأسبوع أولًا",
    });
  const plan = await groqJson(
    userId,
    "wijha_shopping_list",
    mealShoppingPlan,
    "Build one combined grocery shopping list that a household needs to cook these meals during one week. Merge duplicates into a single line. name is the item in Arabic and nameEn the same item in English. quantity is a short approximate amount in Arabic (for example: 1 كيلو، حبتين، علبة) and quantityEn the same amount in English (for example: 1 kg, 2 pieces, 1 can); both empty when unclear. Skip meals whose note says they are ordered or eaten out. List ingredients only: no recipes, nutrition, health or diet advice. At most 80 lines.",
    meals.map(m => ({
      day: m.date,
      meal: mealSlotLabelsEn[m.slot as MealSlot],
      title: m.title,
      note: m.note,
    }))
  );
  const db = await requireMealBoard(boardId);
  return db.transaction(async tx => {
    await tx
      .select({ id: managementBoards.id })
      .from(managementBoards)
      .where(eq(managementBoards.id, boardId))
      .for("update");
    const owned = and(
      eq(shopping.boardId, boardId),
      eq(shopping.weekStart, week[0])
    );
    const current = await tx.select().from(shopping).where(owned);
    const ticked = new Set(
      current.filter(i => i.checked).map(i => shoppingKey(i.name))
    );
    const manual = new Set(
      current.filter(i => !i.generated).map(i => shoppingKey(i.name))
    );
    await tx.delete(shopping).where(and(owned, eq(shopping.generated, true)));
    const seen = new Set<string>();
    const rows = plan.items
      .map(i => mealShoppingItemFields.parse(i))
      .filter(i => {
        const key = shoppingKey(i.name);
        if (!key || manual.has(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(i => ({
        ...i,
        boardId,
        weekStart: week[0],
        generated: true,
        checked: ticked.has(shoppingKey(i.name)),
      }));
    if (rows.length) await tx.insert(shopping).values(rows);
    return { count: rows.length };
  });
}

export async function addShoppingItem(
  boardId: number,
  input: {
    date: string;
    name: string;
    nameEn: string;
    quantity: string;
    quantityEn: string;
  }
) {
  const db = await requireMealBoard(boardId);
  const { date, ...item } = input;
  await db
    .insert(shopping)
    .values({ ...item, boardId, weekStart: mealWeek(date)[0] });
}

export async function setShoppingChecked(
  boardId: number,
  input: { id: number; checked: boolean }
) {
  const db = await requireMealBoard(boardId);
  const result = await db
    .update(shopping)
    .set({ checked: input.checked })
    .where(and(eq(shopping.id, input.id), eq(shopping.boardId, boardId)));
  if (!result[0].affectedRows)
    throw new TRPCError({ code: "NOT_FOUND", message: "العنصر غير متاح" });
}

export async function removeShoppingItem(boardId: number, id: number) {
  const db = await requireMealBoard(boardId);
  const result = await db
    .delete(shopping)
    .where(and(eq(shopping.id, id), eq(shopping.boardId, boardId)));
  if (!result[0].affectedRows)
    throw new TRPCError({ code: "NOT_FOUND", message: "العنصر غير متاح" });
}
