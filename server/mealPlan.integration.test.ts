import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, createManagementBoard, selectManagementBoard } from "./db";
import { users, boardMemberships, managementBoards } from "../drizzle/schema";
import { appRouter } from "./routers";
import { boardContext } from "./assistantBoard";
import * as assistant from "./assistant";
import { assistantAction } from "../shared/assistant";
import { personalToday } from "../shared/personal";
import { addDays, mealWeek } from "../shared/mealPlan";
import * as mealPlan from "./mealPlan";

describe.skipIf(
  process.env.COMMERCE_INTEGRATION_TEST !== "1" ||
    !process.env.DATABASE_URL?.endsWith("/wjh_commerce_test")
)("meal plan persistence, sharing and assistant", () => {
  let owner: typeof users.$inferSelect,
    member: typeof users.$inferSelect,
    viewer: typeof users.$inferSelect;
  let boardId: number;
  const week = mealWeek(personalToday());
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
    boardId = (await createManagementBoard("أكل البيت", owner.id, "meal_plan"))
      .id;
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

  it("starts empty and shares cells between members with version checks", async () => {
    const start = await caller(owner).mealPlan.overview();
    expect(start.entries).toHaveLength(0);
    expect(start.week).toEqual(week);
    const saved = await caller(owner).mealPlan.saveEntry({
      date: week[1],
      slot: "lunch",
      title: "كبسة",
      note: "بدون بصل",
      version: null,
    });
    expect(saved.version).toBe(1);
    const seen = await caller(member).mealPlan.overview();
    expect(seen.entries).toMatchObject([
      { date: week[1], slot: "lunch", title: "كبسة", note: "بدون بصل" },
    ]);
    // A second "first save" of the same cell must not overwrite it.
    await expect(
      caller(member).mealPlan.saveEntry({
        date: week[1],
        slot: "lunch",
        title: "مندي",
        note: "",
        version: null,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await caller(member).mealPlan.saveEntry({
      date: week[1],
      slot: "lunch",
      title: "مندي",
      note: "بدون بصل",
      version: 1,
    });
    await expect(
      caller(owner).mealPlan.saveEntry({
        date: week[1],
        slot: "lunch",
        title: "قديم",
        note: "",
        version: 1,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const after = await caller(owner).mealPlan.overview();
    expect(after.entries[0]).toMatchObject({
      title: "مندي",
      version: 2,
      updatedBy: member.id,
    });
    expect(after.recentTitles).toContain("مندي");
  });

  it("keeps viewers read-only", async () => {
    expect((await caller(viewer).mealPlan.overview()).entries).toHaveLength(1);
    await expect(
      caller(viewer).mealPlan.saveEntry({
        date: week[2],
        slot: "dinner",
        title: "شوربة",
        note: "",
        version: null,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("loads other weeks and copies only into empty cells", async () => {
    const next = mealWeek(addDays(week[0], 7));
    await caller(owner).mealPlan.saveEntry({
      date: next[1],
      slot: "breakfast",
      title: "فول",
      note: "",
      version: null,
    });
    await caller(owner).mealPlan.saveEntry({
      date: next[1],
      slot: "lunch",
      title: "سمك",
      note: "",
      version: null,
    });
    const result = await caller(owner).mealPlan.copyWeek({
      from: week[0],
      to: next[0],
    });
    // week[1] lunch (مندي) cannot replace the existing سمك.
    expect(result.copied).toBe(0);
    await caller(owner).mealPlan.saveEntry({
      date: week[3],
      slot: "snack",
      title: "تمر",
      note: "",
      version: null,
    });
    expect(
      (await caller(owner).mealPlan.copyWeek({ from: week[0], to: next[0] }))
        .copied
    ).toBe(1);
    const view = await caller(owner).mealPlan.overview({ date: next[4] });
    expect(view.week).toEqual(next);
    expect(view.entries.map(e => [e.date, e.slot, e.title]).sort()).toEqual(
      [
        [next[1], "breakfast", "فول"],
        [next[1], "lunch", "سمك"],
        [next[3], "snack", "تمر"],
      ].sort()
    );
  });

  it("applies a reviewed assistant draft to empty and filled cells", async () => {
    await assistant.saveSettings(
      owner.id,
      "gsk_" + "not-real-local-test-key".repeat(2)
    );
    const context = await boardContext(boardId, owner.id);
    expect(context.meals).toBe(true);
    const lunch = context.tasks.find(
      t => t.dueDate === week[1] && t.sectionId === 2
    )!;
    const actions = [
      assistantAction.parse({ ...lunch, title: "مرقوق" }),
      assistantAction.parse({
        taskId: null,
        version: null,
        title: "شوربة عدس",
        sectionId: 3,
        assigneeUserId: null,
        dueDate: week[5],
      }),
    ];
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply: "جهزت التعديلات للمراجعة",
                  actions,
                }),
              },
            },
          ],
        })
      )
    );
    const result = await caller(owner).assistant.chat({
      boardId,
      message: "غيّر غداء الاثنين لمرقوق وحط شوربة عدس عشاء الجمعة",
      history: [],
    });
    expect(result.actions).toHaveLength(2);
    // Nothing changes before review.
    expect(
      (await caller(owner).mealPlan.overview()).entries.find(
        e => e.id === lunch.taskId
      )?.title
    ).toBe("مندي");
    await caller(owner).assistant.acceptDraft({
      boardId,
      draftId: result.draftId!,
      actions: result.actions,
    });
    const after = (await caller(owner).mealPlan.overview()).entries;
    expect(after.find(e => e.id === lunch.taskId)).toMatchObject({
      title: "مرقوق",
      note: "بدون بصل",
    });
    expect(
      after.find(e => e.date === week[5] && e.slot === "dinner")?.title
    ).toBe("شوربة عدس");
  });

  const groqReply = (content: unknown) =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(content) } }],
      })
    );

  it("translates changed cells automatically and keeps typed English", async () => {
    const mock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const cells = JSON.parse(body.messages[1].content) as Array<{
          id: number;
          title: string;
          note: string;
        }>;
        return groqReply({
          items: cells.map(c => ({
            id: c.id,
            titleEn: `EN:${c.title}`,
            noteEn: c.note ? `EN:${c.note}` : "",
          })),
        });
      });
    const before = await caller(owner).mealPlan.overview();
    const pendingCount = before.entries.filter(
      e => (e.title || e.note) && e.translatedFrom === null
    ).length;
    expect(pendingCount).toBeGreaterThan(0);
    const result = await caller(owner).mealPlan.translateWeek({
      date: week[0],
    });
    expect(result.translated).toBe(pendingCount);
    const lunch = (await caller(owner).mealPlan.overview()).entries.find(
      e => e.date === week[1] && e.slot === "lunch"
    )!;
    expect(lunch).toMatchObject({
      titleEn: "EN:مرقوق",
      noteEn: "EN:بدون بصل",
    });
    // Translation never bumps the version a partner may be editing from.
    const versionBefore = before.entries.find(e => e.id === lunch.id)!.version;
    expect(lunch.version).toBe(versionBefore);
    // Nothing left to translate: no second request.
    mock.mockClear();
    expect(
      (await caller(owner).mealPlan.translateWeek({ date: week[0] })).translated
    ).toBe(0);
    expect(mock).not.toHaveBeenCalled();
    // Typed English and a recipe link are stored as given.
    await caller(member).mealPlan.saveEntry({
      date: week[1],
      slot: "lunch",
      title: "مرقوق",
      note: "بدون بصل",
      recipeUrl: "https://example.com/margoog",
      english: { titleEn: "Margoog stew", noteEn: "No onion" },
      version: lunch.version,
    });
    const typed = (await caller(owner).mealPlan.overview()).entries.find(
      e => e.id === lunch.id
    )!;
    expect(typed).toMatchObject({
      titleEn: "Margoog stew",
      recipeUrl: "https://example.com/margoog",
    });
    expect(
      (await caller(owner).mealPlan.translateWeek({ date: week[0] })).translated
    ).toBe(0);
    await expect(
      caller(viewer).mealPlan.translateWeek({ date: week[0] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("asks for a Groq key before translating for a member without one", async () => {
    await caller(member).mealPlan.saveEntry({
      date: week[6],
      slot: "breakfast",
      title: "فطائر",
      note: "",
      version: null,
    });
    await expect(
      caller(member).mealPlan.translateWeek({ date: week[0] })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("generates the shopping list and keeps own and ticked items", async () => {
    let call = 0;
    const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      groqReply({
        items:
          call++ === 0
            ? [
                {
                  name: "رز",
                  nameEn: "Rice",
                  quantity: "2 كيلو",
                  quantityEn: "2 kg",
                },
                { name: "بصل", nameEn: "Onion", quantity: "", quantityEn: "" },
                { name: "خبز", nameEn: "Bread", quantity: "", quantityEn: "" },
              ]
            : [
                {
                  name: "رز",
                  nameEn: "Rice",
                  quantity: "3 كيلو",
                  quantityEn: "3 kg",
                },
                { name: "خبز", nameEn: "Bread", quantity: "", quantityEn: "" },
                {
                  name: "عدس",
                  nameEn: "Lentils",
                  quantity: "",
                  quantityEn: "",
                },
              ],
      })
    );
    const client = caller(owner);
    await client.mealPlan.addShoppingItem({
      date: week[3],
      name: "خبز",
      nameEn: "",
      quantity: "ربطة",
      quantityEn: "",
    });
    expect(
      (await client.mealPlan.generateShopping({ date: week[2] })).count
    ).toBe(2);
    const sent = String(mock.mock.calls[0][1]?.body);
    expect(sent).toContain("مرقوق");
    expect(sent).not.toContain("example.com");
    let list = await client.mealPlan.shopping({ date: week[0] });
    expect(list.map(i => i.name).sort()).toEqual(["بصل", "خبز", "رز"].sort());
    const rice = list.find(i => i.name === "رز")!;
    await client.mealPlan.setShoppingChecked({ id: rice.id, checked: true });
    await client.mealPlan.generateShopping({ date: week[0] });
    list = await client.mealPlan.shopping({ date: week[0] });
    expect(list.map(i => i.name).sort()).toEqual(["خبز", "رز", "عدس"].sort());
    expect(list.find(i => i.name === "رز")).toMatchObject({
      checked: true,
      quantity: "3 كيلو",
      quantityEn: "3 kg",
    });
    expect(list.find(i => i.name === "خبز")).toMatchObject({
      generated: false,
      quantity: "ربطة",
    });
    // Another week has its own list.
    expect(
      await client.mealPlan.shopping({ date: addDays(week[0], 7) })
    ).toHaveLength(0);
    await expect(
      caller(viewer).mealPlan.setShoppingChecked({
        id: rice.id,
        checked: false,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const bread = list.find(i => i.name === "خبز")!;
    await client.mealPlan.removeShoppingItem({ id: bread.id });
    expect(
      (await client.mealPlan.shopping({ date: week[0] })).some(
        i => i.id === bread.id
      )
    ).toBe(false);
    await expect(
      client.mealPlan.generateShopping({ date: addDays(week[0], 70) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses meal plan calls on other templates and deleted boards", async () => {
    await createManagementBoard("شخصية", owner.id, "personal");
    await expect(caller(owner).mealPlan.overview()).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await selectManagementBoard(owner.id, boardId);
    const db = (await getDb())!;
    await db
      .update(managementBoards)
      .set({ deletedAt: new Date() })
      .where(eq(managementBoards.id, boardId));
    await expect(mealPlan.overview(boardId)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
