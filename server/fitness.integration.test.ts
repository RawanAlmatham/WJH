import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, createManagementBoard, selectManagementBoard } from "./db";
import {
  users,
  boardMemberships,
  assistantDrafts,
  fitnessPlanDays,
  managementBoards,
} from "../drizzle/schema";
import { appRouter } from "./routers";
import { boardContext } from "./assistantBoard";
import * as assistant from "./assistant";
import { assistantAction } from "../shared/assistant";
import { personalToday } from "../shared/personal";
import { addDays } from "../shared/fitness";
import * as fitness from "./fitness";

describe.skipIf(
  process.env.COMMERCE_INTEGRATION_TEST !== "1" ||
    !process.env.DATABASE_URL?.endsWith("/wjh_commerce_test")
)("fitness persistence, privacy and assistant", () => {
  let owner: typeof users.$inferSelect,
    member: typeof users.$inferSelect,
    viewer: typeof users.$inferSelect;
  let boardId: number;
  const caller = (user: typeof users.$inferSelect) =>
    appRouter.createCaller({
      user,
      req: { headers: {} } as any,
      res: {} as any,
    });
  beforeAll(async () => {
    const db = (await getDb())!;
    const accounts = [];
    for (const name of ["owner", "member", "viewer"]) {
      const id = Number(
        (await db.insert(users).values({ openId: nanoid(), name }))[0].insertId
      );
      accounts.push((await db.select().from(users).where(eq(users.id, id)))[0]);
    }
    [owner, member, viewer] = accounts;
    boardId = (await createManagementBoard("لياقتي", owner.id, "fitness")).id;
    for (const [user, role] of [
      [member, "member"],
      [viewer, "viewer"],
    ] as const) {
      await db
        .insert(boardMemberships)
        .values({ boardId, userId: user.id, role });
      await selectManagementBoard(user.id, boardId);
    }
    await selectManagementBoard(owner.id, boardId);
  });
  afterEach(() => vi.restoreAllMocks());

  it("seeds a generic seven-day plan once per member", async () => {
    const [a, b] = await Promise.all([
      caller(owner).fitness.overview(),
      caller(owner).fitness.overview(),
    ]);
    expect(a.days).toHaveLength(7);
    expect(b.days.map(d => d.id)).toEqual(a.days.map(d => d.id));
    expect(a.days.map(d => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(a.logs).toHaveLength(0);
    expect(a.routines).toHaveLength(0);
    expect(a.week).toContain(a.today);
    const other = await caller(member).fitness.overview();
    expect(other.days).toHaveLength(7);
    expect(other.days[0].id).not.toBe(a.days[0].id);
  });

  it("edits plan days with version protection and only for their owner", async () => {
    const client = caller(owner);
    const day = (await client.fitness.overview()).days[3];
    await client.fitness.savePlanDay({
      id: day.id,
      version: day.version,
      title: "سباحة",
      minutes: 45,
      routineId: null,
    });
    await expect(
      client.fitness.savePlanDay({
        id: day.id,
        version: day.version,
        title: "قديم",
        minutes: 10,
        routineId: null,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      caller(member).fitness.savePlanDay({
        id: day.id,
        version: day.version + 1,
        title: "تعديل من عضو آخر",
        minutes: 10,
        routineId: null,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      caller(viewer).fitness.savePlanDay({
        id: day.id,
        version: day.version + 1,
        title: "مشاهد",
        minutes: 10,
        routineId: null,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const saved = (await client.fitness.overview()).days[3];
    expect(saved).toMatchObject({ title: "سباحة", minutes: 45 });
  });

  it("logs sessions with sets, marks the day, and keeps them per member", async () => {
    const client = caller(owner);
    const data = await client.fitness.overview();
    const exercise = data.exercises[1];
    const routine = await client.fitness.saveRoutine({
      name: "جلسة قوة",
      exerciseIds: [exercise.id],
    });
    await expect(
      caller(member).fitness.saveRoutine({
        name: "سرقة",
        exerciseIds: [exercise.id],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const today = personalToday();
    await client.fitness.saveLog({
      date: today,
      title: "جلسة قوة",
      minutes: 35,
      note: "",
      routineId: routine.id,
      sets: [
        {
          exerciseId: exercise.id,
          name: exercise.name,
          weightKg: 12.5,
          reps: 10,
          done: true,
        },
      ],
    });
    await expect(
      client.fitness.saveLog({
        date: addDays(today, 1),
        title: "غدًا",
        minutes: 10,
        note: "",
        routineId: null,
        sets: [],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const after = await client.fitness.overview();
    expect(after.logs).toHaveLength(1);
    expect(after.logs[0].sets[0]).toMatchObject({ weightKg: 12.5, reps: 10 });
    expect(after.doneDates).toContain(today);
    const theirs = await caller(member).fitness.overview();
    expect(theirs.logs).toHaveLength(0);
    expect(theirs.doneDates).toHaveLength(0);
    await expect(
      caller(member).fitness.removeLog({
        id: after.logs[0].id,
        version: after.logs[0].version,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await client.fitness.setDayDone({ date: today, done: false });
    await client.fitness.removeLog({
      id: after.logs[0].id,
      version: after.logs[0].version,
    });
    const cleared = await client.fitness.overview();
    expect(cleared.logs).toHaveLength(0);
    expect(cleared.doneDates).not.toContain(today);
  });

  it("archiving a routine unlinks plan days but keeps it out of new links", async () => {
    const client = caller(owner);
    const data = await client.fitness.overview();
    const routine = data.routines.find(r => !r.archived)!;
    const day = data.days[1];
    await client.fitness.savePlanDay({
      id: day.id,
      version: day.version,
      title: day.title,
      minutes: day.minutes,
      routineId: routine.id,
    });
    await client.fitness.archiveRoutine({
      id: routine.id,
      version: routine.version,
    });
    const after = await client.fitness.overview();
    expect(after.days[1].routineId).toBeNull();
    await expect(
      client.fitness.savePlanDay({
        id: after.days[1].id,
        version: after.days[1].version,
        title: day.title,
        minutes: day.minutes,
        routineId: routine.id,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("keeps feeling check-ins private to their author and away from the assistant", async () => {
    await caller(owner).fitness.saveCheckin({
      date: personalToday(),
      area: "PRIVATE_KNEE_NOTE",
      level: 5,
      note: "",
    });
    expect(await caller(owner).fitness.checkins()).toHaveLength(1);
    expect(await caller(member).fitness.checkins()).toHaveLength(0);
    const [mine] = await caller(owner).fitness.checkins();
    await expect(
      caller(member).fitness.removeCheckin({ id: mine.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const context = await boardContext(boardId, owner.id);
    expect(JSON.stringify(context)).not.toContain("PRIVATE_KNEE_NOTE");
    await caller(owner).fitness.removeCheckin({ id: mine.id });
    expect(await caller(owner).fitness.checkins()).toHaveLength(0);
  });

  it("applies a reviewed assistant draft to the member's own plan only", async () => {
    const db = (await getDb())!;
    await assistant.saveSettings(
      owner.id,
      "gsk_" + "not-real-local-test-key".repeat(2)
    );
    const context = await boardContext(boardId, owner.id);
    const otherDays = await db
      .select()
      .from(fitnessPlanDays)
      .where(eq(fitnessPlanDays.userId, member.id));
    await db
      .update(fitnessPlanDays)
      .set({ title: "PRIVATE_MEMBER_PLAN" })
      .where(eq(fitnessPlanDays.id, otherDays[0].id));
    const thursday = context.tasks[4];
    const action = assistantAction.parse({
      ...thursday,
      title: "مشي",
      minutes: 25,
    });
    const mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply: "جهزت نقل المشي للمراجعة",
                  actions: [action],
                }),
              },
            },
          ],
        })
      )
    );
    const result = await caller(owner).assistant.chat({
      boardId,
      message: "انقل المشي إلى الخميس",
      history: [],
    });
    expect(String(mock.mock.calls[0][1]?.body)).not.toContain(
      "PRIVATE_MEMBER_PLAN"
    );
    // Nothing changes before the member reviews and accepts.
    expect((await boardContext(boardId, owner.id)).tasks[4].title).toBe(
      thursday.title
    );
    await caller(owner).assistant.acceptDraft({
      boardId,
      draftId: result.draftId!,
      actions: result.actions,
    });
    const saved = (await caller(owner).fitness.overview()).days[4];
    expect(saved).toMatchObject({ title: "مشي", minutes: 25 });
    const foreign = assistantAction.parse({
      ...action,
      taskId: otherDays[4].id,
      version: otherDays[4].version,
    });
    const id = nanoid(32);
    await db.insert(assistantDrafts).values({
      id,
      boardId,
      userId: owner.id,
      actions: [foreign],
      expiresAt: new Date(Date.now() + 600000),
    });
    await expect(
      assistant.applyDraft(boardId, owner.id, id, [foreign])
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses fitness calls on other templates and deleted boards", async () => {
    const other = await createManagementBoard("شخصية", owner.id, "personal");
    await expect(caller(owner).fitness.overview()).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await selectManagementBoard(owner.id, boardId);
    expect((await caller(owner).fitness.overview()).days).toHaveLength(7);
    const db = (await getDb())!;
    await db
      .update(managementBoards)
      .set({ deletedAt: new Date() })
      .where(eq(managementBoards.id, boardId));
    await expect(fitness.overview(boardId, owner.id)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
