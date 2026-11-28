import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "./_core/trpc";
import * as db from "./db";
import * as boardLifecycle from "./boardLifecycle";
import { createSessionToken } from "./_core/auth";
import { ENV } from "./_core/env";
import { hashPassword, verifyPassword } from "./_core/password";
import { boardModules } from "@shared/boardModules";
import { presentationSections } from "@shared/presentationSections";
import { notificationTypes } from "@shared/notificationTypes";
import * as notificationService from "./notifications";
import * as ideaLab from "./ideaLab";
import * as commerce from "./commerce";
import * as personal from "./personal";
import * as fitness from "./fitness";
import * as mealPlan from "./mealPlan";
import * as business from "./business";
import { businessSave } from "../shared/business";
import { personalTaskFields, personalDate } from "../shared/personal";
import {
  fitnessCheckinFields,
  fitnessExerciseFields,
  fitnessLogFields,
  fitnessPlanDayFields,
  fitnessRoutineFields,
} from "../shared/fitness";
import {
  mealCopyWeek,
  mealEntrySave,
  mealShoppingItemFields,
} from "../shared/mealPlan";
import * as assistant from "./assistant";
import { boardContext } from "./assistantBoard";
import {
  assistantAction,
  assistantHistory,
  audioFormats,
  MAX_AUDIO_BYTES,
} from "../shared/assistant";
import { boardTemplates } from "@shared/boardTemplates";
import { commerceTaskFields, commerceResourceFields } from "../shared/commerce";
import * as consultationService from "./consultations";
import { consultationFieldsSchema } from "../shared/consultations";
import {
  decryptPersonalApiKey,
  encryptPersonalApiKey,
  extractPublicSource,
  summarizeWithOpenAi,
  suggestConsultationQuestions,
} from "./aiProvider";
import {
  listOAuthConnections,
  revokeAllOAuthTokensForUser,
} from "./mcp/oauthStore";

const taskStatus = z.enum([
  "not_started",
  "in_progress",
  "blocked",
  "in_review",
  "complete",
  "overdue",
]);
const taskInterviewInput = z.object({
  participantLabel: z.string().trim().min(1).max(180),
  interviewDate: z.date().nullable().optional(),
  status: z.enum(["planned", "completed", "transcribed", "analyzed"]),
  recordingUrl: z
    .union([z.literal(""), z.string().trim().url().max(1024)])
    .optional(),
  recordingConsent: z.boolean().optional(),
  transcript: z.string().max(100_000).nullable().optional(),
  summary: z.string().max(10_000).nullable().optional(),
  insights: z.string().max(10_000).nullable().optional(),
  themes: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
});
const projectStatus = z.enum([
  "planned",
  "in_progress",
  "in_review",
  "complete",
  "blocked",
]);

async function bestEffortNotification<T>(
  operation: string,
  action: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    console.error(`[Notifications] ${operation} failed`, error);
    return undefined;
  }
}

const platformManagerProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "manager" && ctx.user.role !== "admin")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "إنشاء اللوحات متاح لمدير المنصة أو مدير لوحة فقط",
    });
  return next();
});
const boardProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const activeBoardId = await db.getActiveBoardId(ctx.user.id);
  if (!activeBoardId)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "اختر لوحة عمل أو أنشئ لوحة جديدة أولًا",
    });
  return next({ ctx: { ...ctx, activeBoardId } });
});
const managerProcedure = boardProcedure.use(async ({ ctx, next }) => {
  if (ctx.user.role === "admin") return next();
  if (!(await db.hasBoardRole(ctx.user.id, ["manager"], ctx.activeBoardId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذه العملية متاحة لمدير اللوحة فقط",
    });
  return next();
});
const teamMemberProcedure = boardProcedure.use(async ({ ctx, next }) => {
  if (
    await db.hasBoardRole(ctx.user.id, ["manager", "member"], ctx.activeBoardId)
  )
    return next();
  throw new TRPCError({
    code: "FORBIDDEN",
    message: "يلزم أن تكون عضوًا في فريق اللوحة لتنفيذ هذه العملية",
  });
});

async function requireProjectAccess(
  userId: number,
  boardId: number,
  projectId: number | null | undefined
) {
  if (!projectId) return;
  if (!(await db.canUserAccessProject(userId, boardId, projectId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذا المشروع غير متاح لحسابك",
    });
}

async function requireTaskAccess(
  userId: number,
  boardId: number,
  taskId: number
) {
  if (!(await db.canUserAccessTask(userId, boardId, taskId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذه المهمة غير متاحة لحسابك",
    });
}

async function requireDeliverableAccess(
  userId: number,
  boardId: number,
  deliverableId: number
) {
  if (!(await db.canUserAccessDeliverable(userId, boardId, deliverableId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذا المخرج غير متاح لحسابك",
    });
}

async function requireResearchFeedItemAccess(
  userId: number,
  boardId: number,
  feedItemId: number
) {
  if (!(await db.canUserAccessResearchFeedItem(userId, boardId, feedItemId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذه الخلاصة مرتبطة بمشروع غير متاح لحسابك",
    });
}

async function requireLessonAccess(
  userId: number,
  boardId: number,
  lessonId: number
) {
  if (!(await db.canUserAccessLesson(userId, boardId, lessonId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذا الدرس مرتبط بمشروع غير متاح لحسابك",
    });
}

async function requireCalendarEventAccess(
  userId: number,
  boardId: number,
  eventId: number
) {
  if (!(await db.canUserAccessCalendarEvent(userId, boardId, eventId)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "هذا الموعد مرتبط بمشروع غير متاح لحسابك",
    });
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    signup: publicProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(160),
          email: z.string().trim().email().max(320),
          password: z.string().min(8).max(200),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const email = input.email.toLowerCase();
        const existing = await db.getUserByOpenId(db.localUserId(email));
        if (existing?.passwordHash)
          throw new TRPCError({
            code: "CONFLICT",
            message: "يوجد حساب مسجل بهذا البريد",
          });
        const openId = db.localUserId(email);
        await db.upsertUser({
          openId,
          name: input.name,
          email,
          passwordHash: await hashPassword(input.password),
          loginMethod: "local",
          lastSignedIn: new Date(),
        });
        const user = await db.getUserByOpenId(openId);
        if (!user)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "تعذر إنشاء المستخدم. تحقق من قاعدة البيانات",
          });
        const token = await createSessionToken(user.id);
        ctx.res.cookie(COOKIE_NAME, token, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: 1000 * 60 * 60 * 24 * 365,
        });
        return user;
      }),
    login: publicProcedure
      .input(
        z.object({
          email: z.string().trim().email().max(320),
          password: z.string().min(1).max(200),
        })
      )
      .mutation(async ({ input, ctx }) => {
        let user = await db.getUserByOpenId(db.localUserId(input.email));
        if (
          !user?.passwordHash ||
          !(await verifyPassword(input.password, user.passwordHash))
        ) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "البريد الإلكتروني أو كلمة المرور غير صحيحة",
          });
        }
        user = await db.ensureConfiguredAdmin(user);
        const token = await createSessionToken(user.id);
        ctx.res.cookie(COOKIE_NAME, token, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: 1000 * 60 * 60 * 24 * 365,
        });
        return user;
      }),
    logout: publicProcedure
      .input(
        z
          .object({ pushEndpoint: z.string().url().max(512).optional() })
          .optional()
      )
      .mutation(async ({ ctx, input }) => {
        if (ctx.user && input?.pushEndpoint)
          await bestEffortNotification(
            "unlink push subscription on logout",
            () =>
              notificationService.removeBrowserPushSubscription(
                ctx.user!.id,
                input.pushEndpoint!
              )
          );
        ctx.res.clearCookie(COOKIE_NAME, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: -1,
        });
        return { success: true } as const;
      }),
    mcpConnections: protectedProcedure.query(({ ctx }) =>
      listOAuthConnections(ctx.user.id)
    ),
    revokeMcpConnections: protectedProcedure.mutation(({ ctx }) =>
      revokeAllOAuthTokensForUser(ctx.user.id)
    ),
  }),
  managerInvitations: router({
    byToken: publicProcedure
      .input(z.object({ token: z.string().min(12).max(64) }))
      .query(({ input }) => db.getManagerInvitationByToken(input.token)),
    accept: protectedProcedure
      .input(z.object({ token: z.string().min(12).max(64) }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await db.acceptManagerInvitation(input.token, ctx.user);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "تعذر قبول دعوة مدير اللوحة",
          });
        }
      }),
  }),
  admin: router({
    overview: adminProcedure.query(() => db.getAdminOverview()),
    inviteManager: adminProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(160),
          email: z.string().trim().email().max(320),
        })
      )
      .mutation(({ input, ctx }) =>
        db.createManagerInvitation(input, ctx.user.id)
      ),
    cancelManagerInvitation: adminProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input }) => db.cancelManagerInvitation(input.id)),
    reissueManagerInvitation: adminProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.reissueManagerInvitation(input.id, ctx.user.id)
      ),
    updateBoardMemberAccess: adminProcedure
      .input(
        z.object({
          memberId: z.number().int().positive(),
          accessRole: z.enum(["manager", "member", "viewer"]),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateBoardMemberAccess({ ...input, actingUserId: ctx.user.id })
      ),
    setBoardMemberActive: adminProcedure
      .input(
        z.object({
          memberId: z.number().int().positive(),
          active: z.boolean(),
        })
      )
      .mutation(({ input, ctx }) =>
        db.setBoardMemberActive({ ...input, actingUserId: ctx.user.id })
      ),
  }),
  boards: router({
    management: protectedProcedure.query(({ ctx }) =>
      boardLifecycle.list(ctx.user.id)
    ),
    leave: protectedProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          successorUserId: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) => boardLifecycle.leave(ctx.user.id, input)),
    delete: protectedProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          confirmName: z.string().min(1).max(180),
        })
      )
      .mutation(({ ctx, input }) => boardLifecycle.trash(ctx.user.id, input)),
    restore: protectedProcedure
      .input(z.object({ boardId: z.number().int().positive() }))
      .mutation(({ ctx, input }) =>
        boardLifecycle.restore(ctx.user.id, input.boardId)
      ),
    mine: protectedProcedure.query(({ ctx }) => db.listUserBoards(ctx.user.id)),
    create: protectedProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(180),
          template: z.enum(boardTemplates),
          starterTasks: z.boolean().default(false),
        })
      )
      .mutation(({ input, ctx }) =>
        db.createManagementBoard(
          input.name,
          ctx.user.id,
          input.template,
          input.starterTasks
        )
      ),
    select: protectedProcedure
      .input(z.object({ boardId: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.selectManagementBoard(ctx.user.id, input.boardId)
      ),
    joinByCode: protectedProcedure
      .input(z.object({ joinCode: z.string().trim().min(6).max(12) }))
      .mutation(async ({ input, ctx }) => {
        const board = await db.getBoardByJoinCode(input.joinCode);
        if (!board)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "لم نعثر على لوحة بهذا الرمز",
          });
        return db.joinManagementBoard(board.id, ctx.user.id);
      }),
    joinByLink: protectedProcedure
      .input(z.object({ inviteToken: z.string().min(20).max(64) }))
      .mutation(async ({ input, ctx }) => {
        const board = await db.getBoardByInviteToken(input.inviteToken);
        if (!board)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "رابط الانضمام غير صالح أو انتهت صلاحيته",
          });
        return db.joinManagementBoard(board.id, ctx.user.id);
      }),
  }),
  assistant: router({
    context: boardProcedure
      .input(z.object({ boardId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        if (input.boardId !== ctx.activeBoardId)
          throw new TRPCError({
            code: "CONFLICT",
            message: "افتح المساعد من اللوحة الحالية",
          });
        const {
          tasks: _tasks,
          extra: _extra,
          ...metadata
        } = await boardContext(ctx.activeBoardId, ctx.user.id);
        return metadata;
      }),
    settings: protectedProcedure.query(({ ctx }) =>
      assistant.settings(ctx.user.id)
    ),
    saveSettings: protectedProcedure
      .input(
        z.object({
          apiKey: z
            .string()
            .trim()
            .regex(
              /^gsk_[A-Za-z0-9_-]{20,250}$/,
              "أدخل مفتاح Groq صالحًا يبدأ بـ gsk_"
            ),
        })
      )
      .mutation(({ ctx, input }) =>
        assistant.saveSettings(ctx.user.id, input.apiKey)
      ),
    removeSettings: protectedProcedure.mutation(({ ctx }) =>
      assistant.removeSettings(ctx.user.id)
    ),
    chat: boardProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          message: z.string().trim().min(1).max(6000),
          history: assistantHistory.default([]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        if (input.boardId !== ctx.activeBoardId)
          throw new TRPCError({
            code: "CONFLICT",
            message: "تغيّرت اللوحة. افتح المساعد من اللوحة الحالية.",
          });
        return assistant.chat(
          ctx.activeBoardId,
          ctx.user.id,
          input,
          await db.hasBoardRole(
            ctx.user.id,
            ["manager", "member"],
            ctx.activeBoardId
          )
        );
      }),
    transcribe: boardProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          audio: z
            .string()
            .min(16)
            .max(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 4),
          format: z.enum(audioFormats),
        })
      )
      .mutation(({ ctx, input }) => {
        if (input.boardId !== ctx.activeBoardId)
          throw new TRPCError({
            code: "CONFLICT",
            message: "تغيّرت اللوحة. افتح المساعد من اللوحة الحالية.",
          });
        return assistant.transcribe(ctx.activeBoardId, ctx.user.id, input);
      }),
    acceptDraft: teamMemberProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          draftId: z.string().length(32),
          actions: z.array(assistantAction).min(1).max(8),
        })
      )
      .mutation(({ ctx, input }) => {
        if (input.boardId !== ctx.activeBoardId)
          throw new TRPCError({
            code: "CONFLICT",
            message: "تغيّرت اللوحة. افتح المساعد من اللوحة الحالية.",
          });
        return assistant.applyDraft(
          ctx.activeBoardId,
          ctx.user.id,
          input.draftId,
          input.actions
        );
      }),
  }),
  business: router({
    overview: boardProcedure
      .input(z.object({ boardId: z.number().int().positive() }))
      .query(({ ctx, input }) => business.overview(input.boardId, ctx.user.id)),
    save: protectedProcedure
      .input(businessSave)
      .mutation(({ ctx, input }) =>
        business.save(input.boardId, ctx.user.id, input)
      ),
    action: protectedProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          id: z.number().int().positive(),
          version: z.number().int().positive(),
          action: z.enum([
            "archive",
            "restore",
            "convert",
            "settle",
            "reimburse",
          ]),
        })
      )
      .mutation(({ ctx, input }) =>
        business.action(input.boardId, ctx.user.id, input)
      ),
    upload: protectedProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          name: z.string().min(1).max(240),
          mime: z.string().max(120),
          body: z.string().min(4).max(13981016),
        })
      )
      .mutation(({ ctx, input }) =>
        business.upload(input.boardId, ctx.user.id, input)
      ),
    download: protectedProcedure
      .input(
        z.object({
          boardId: z.number().int().positive(),
          id: z.number().int().positive(),
        })
      )
      .query(({ ctx, input }) =>
        business.download(input.boardId, ctx.user.id, input.id)
      ),
  }),
  personal: router({
    overview: boardProcedure.query(({ ctx }) =>
      personal.overview(ctx.activeBoardId, ctx.user.id)
    ),
    saveCategory: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          name: z.string().trim().min(1).max(100),
        })
      )
      .mutation(({ ctx, input }) =>
        personal.saveCategory(ctx.activeBoardId, ctx.user.id, input)
      ),
    saveTask: teamMemberProcedure
      .input(
        personalTaskFields.safeExtend({
          id: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        personal.saveTask(ctx.activeBoardId, ctx.user.id, input)
      ),
    setState: teamMemberProcedure
      .input(
        z
          .object({
            id: z.number().int().positive(),
            version: z.number().int().positive(),
            done: z.boolean().optional(),
            focus: z.boolean().optional(),
          })
          .refine(v => v.done !== undefined || v.focus !== undefined)
      )
      .mutation(({ ctx, input }) =>
        personal.setState(ctx.activeBoardId, ctx.user.id, input)
      ),
  }),
  fitness: router({
    overview: boardProcedure.query(({ ctx }) =>
      fitness.overview(ctx.activeBoardId, ctx.user.id)
    ),
    savePlanDay: teamMemberProcedure
      .input(
        fitnessPlanDayFields.extend({
          id: z.number().int().positive(),
          version: z.number().int().positive(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.savePlanDay(ctx.activeBoardId, ctx.user.id, input)
      ),
    setDayDone: teamMemberProcedure
      .input(z.object({ date: personalDate, done: z.boolean() }))
      .mutation(({ ctx, input }) =>
        fitness.setDayDone(ctx.activeBoardId, ctx.user.id, input)
      ),
    saveLog: teamMemberProcedure
      .input(
        fitnessLogFields.extend({
          id: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.saveLog(ctx.activeBoardId, ctx.user.id, input)
      ),
    removeLog: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          version: z.number().int().positive(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.removeLog(ctx.activeBoardId, ctx.user.id, input)
      ),
    saveExercise: teamMemberProcedure
      .input(
        fitnessExerciseFields.extend({
          id: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.saveExercise(ctx.activeBoardId, ctx.user.id, input)
      ),
    archiveExercise: teamMemberProcedure
      .input(
        z.object({ id: z.number().int().positive(), archived: z.boolean() })
      )
      .mutation(({ ctx, input }) =>
        fitness.archiveExercise(ctx.activeBoardId, ctx.user.id, input)
      ),
    saveRoutine: teamMemberProcedure
      .input(
        fitnessRoutineFields.extend({
          id: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.saveRoutine(ctx.activeBoardId, ctx.user.id, input)
      ),
    archiveRoutine: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          version: z.number().int().positive(),
        })
      )
      .mutation(({ ctx, input }) =>
        fitness.archiveRoutine(ctx.activeBoardId, ctx.user.id, input)
      ),
    checkins: boardProcedure.query(({ ctx }) =>
      fitness.listCheckins(ctx.activeBoardId, ctx.user.id)
    ),
    saveCheckin: teamMemberProcedure
      .input(fitnessCheckinFields)
      .mutation(({ ctx, input }) =>
        fitness.saveCheckin(ctx.activeBoardId, ctx.user.id, input)
      ),
    removeCheckin: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ ctx, input }) =>
        fitness.removeCheckin(ctx.activeBoardId, ctx.user.id, input.id)
      ),
  }),
  mealPlan: router({
    overview: boardProcedure
      .input(z.object({ date: personalDate.optional() }).optional())
      .query(({ ctx, input }) =>
        mealPlan.overview(ctx.activeBoardId, input?.date)
      ),
    saveEntry: teamMemberProcedure
      .input(mealEntrySave)
      .mutation(({ ctx, input }) =>
        mealPlan.saveEntry(ctx.activeBoardId, ctx.user.id, input)
      ),
    copyWeek: teamMemberProcedure
      .input(mealCopyWeek)
      .mutation(({ ctx, input }) =>
        mealPlan.copyWeek(ctx.activeBoardId, ctx.user.id, input)
      ),
    translateWeek: teamMemberProcedure
      .input(z.object({ date: personalDate }))
      .mutation(({ ctx, input }) =>
        mealPlan.translateWeek(ctx.activeBoardId, ctx.user.id, input.date)
      ),
    shopping: boardProcedure
      .input(z.object({ date: personalDate }))
      .query(({ ctx, input }) =>
        mealPlan.listShopping(ctx.activeBoardId, input.date)
      ),
    generateShopping: teamMemberProcedure
      .input(z.object({ date: personalDate }))
      .mutation(({ ctx, input }) =>
        mealPlan.generateShopping(ctx.activeBoardId, ctx.user.id, input.date)
      ),
    addShoppingItem: teamMemberProcedure
      .input(mealShoppingItemFields.extend({ date: personalDate }))
      .mutation(({ ctx, input }) =>
        mealPlan.addShoppingItem(ctx.activeBoardId, input)
      ),
    setShoppingChecked: teamMemberProcedure
      .input(
        z.object({ id: z.number().int().positive(), checked: z.boolean() })
      )
      .mutation(({ ctx, input }) =>
        mealPlan.setShoppingChecked(ctx.activeBoardId, input)
      ),
    removeShoppingItem: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ ctx, input }) =>
        mealPlan.removeShoppingItem(ctx.activeBoardId, input.id)
      ),
  }),
  commerce: router({
    overview: boardProcedure.query(({ ctx }) =>
      commerce.overview(ctx.activeBoardId)
    ),
    saveSection: managerProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          name: z.string().trim().min(1).max(180),
        })
      )
      .mutation(({ ctx, input }) =>
        commerce.saveSection(ctx.activeBoardId, input)
      ),
    archiveSection: managerProcedure
      .input(
        z.object({ id: z.number().int().positive(), archived: z.boolean() })
      )
      .mutation(({ ctx, input }) =>
        commerce.archiveSection(ctx.activeBoardId, input.id, input.archived)
      ),
    moveSection: managerProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          direction: z.enum(["up", "down"]),
        })
      )
      .mutation(({ ctx, input }) =>
        commerce.moveSection(ctx.activeBoardId, input.id, input.direction)
      ),
    saveTask: teamMemberProcedure
      .input(
        commerceTaskFields.extend({
          id: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        commerce.saveTask(ctx.activeBoardId, ctx.user.id, input)
      ),
    archiveTask: teamMemberProcedure
      .input(
        z.object({ id: z.number().int().positive(), archived: z.boolean() })
      )
      .mutation(({ ctx, input }) =>
        commerce.archiveTask(ctx.activeBoardId, input.id, input.archived)
      ),
    saveResource: teamMemberProcedure
      .input(commerceResourceFields)
      .mutation(({ ctx, input }) =>
        commerce.saveResource(ctx.activeBoardId, ctx.user.id, input)
      ),
    archiveResource: teamMemberProcedure
      .input(
        z.object({ id: z.number().int().positive(), archived: z.boolean() })
      )
      .mutation(({ ctx, input }) =>
        commerce.archiveResource(ctx.activeBoardId, input.id, input.archived)
      ),
  }),
  ideaLab: router({
    overview: boardProcedure.query(({ ctx }) =>
      ideaLab.getIdeaLabOverview(ctx.activeBoardId)
    ),
    createProblem: teamMemberProcedure
      .input(
        z.object({
          title: z.string().trim().min(3).max(280),
          description: z.string().trim().max(20_000).optional(),
          category: z.string().trim().max(160).optional(),
          audience: z.string().trim().max(240).optional(),
          ownerUserId: z.number().int().positive().nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabProblem({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateProblem: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(3).max(280).optional(),
          description: z.string().trim().max(20_000).nullable().optional(),
          category: z.string().trim().max(160).nullable().optional(),
          audience: z.string().trim().max(240).nullable().optional(),
          ownerUserId: z.number().int().positive().nullable().optional(),
          stage: z.enum(["raw", "understanding", "validated"]).optional(),
          evidenceStrength: z
            .enum(["none", "low", "medium", "high"])
            .optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabProblem({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    createIdea: teamMemberProcedure
      .input(
        z.object({
          problemId: z.number().int().positive().nullable().optional(),
          title: z.string().trim().min(3).max(280),
          description: z.string().trim().max(20_000).optional(),
          category: z.string().trim().max(160).optional(),
          audience: z.string().trim().max(240).optional(),
          ownerUserId: z.number().int().positive().nullable().optional(),
          valueProposition: z.string().trim().max(20_000).optional(),
          proposedSolution: z.string().trim().max(20_000).optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabIdea({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateIdea: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          problemId: z.number().int().positive().nullable().optional(),
          title: z.string().trim().min(3).max(280).optional(),
          description: z.string().trim().max(20_000).nullable().optional(),
          category: z.string().trim().max(160).nullable().optional(),
          audience: z.string().trim().max(240).nullable().optional(),
          ownerUserId: z.number().int().positive().nullable().optional(),
          stage: z
            .enum([
              "seed",
              "exploration",
              "interviews",
              "experiment",
              "promising",
              "archived",
            ])
            .optional(),
          confidence: z.enum(["low", "medium", "high"]).optional(),
          valueProposition: z.string().trim().max(20_000).nullable().optional(),
          proposedSolution: z.string().trim().max(20_000).nullable().optional(),
          differentiator: z.string().trim().max(20_000).nullable().optional(),
          mvpScope: z.string().trim().max(20_000).nullable().optional(),
          assumptions: z
            .array(z.string().trim().min(1).max(500))
            .max(100)
            .optional(),
          decision: z
            .enum([
              "undecided",
              "continue",
              "pivot",
              "test_more",
              "stop",
              "approved",
            ])
            .optional(),
          decisionRationale: z
            .string()
            .trim()
            .max(20_000)
            .nullable()
            .optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabIdea({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    createSource: teamMemberProcedure
      .input(
        z.object({
          problemId: z.number().int().positive().nullable().optional(),
          ideaId: z.number().int().positive().nullable().optional(),
          url: z.string().trim().url().max(2048),
          sourceType: z.string().trim().min(1).max(32),
          title: z.string().trim().max(500).optional(),
          publisher: z.string().trim().max(240).optional(),
          notes: z.string().trim().max(50_000).optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabSource({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    createInterview: teamMemberProcedure
      .input(
        z.object({
          problemId: z.number().int().positive().nullable().optional(),
          ideaId: z.number().int().positive().nullable().optional(),
          participantLabel: z.string().trim().min(2).max(180),
          interviewDate: z.date().nullable().optional(),
          transcript: z.string().max(100_000).optional(),
          summary: z.string().max(20_000).optional(),
          insights: z.string().max(20_000).optional(),
          themes: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabInterview({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateInterview: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          problemId: z.number().int().positive().nullable().optional(),
          ideaId: z.number().int().positive().nullable().optional(),
          participantLabel: z.string().trim().min(2).max(180).optional(),
          interviewDate: z.date().nullable().optional(),
          status: z
            .enum(["planned", "completed", "transcribed", "analyzed"])
            .optional(),
          transcript: z.string().max(100_000).nullable().optional(),
          summary: z.string().max(20_000).nullable().optional(),
          insights: z.string().max(20_000).nullable().optional(),
          themes: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabInterview({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    createExperiment: teamMemberProcedure
      .input(
        z.object({
          ideaId: z.number().int().positive(),
          title: z.string().trim().min(3).max(280),
          hypothesis: z.string().trim().min(3).max(20_000),
          successMetric: z.string().trim().max(280).optional(),
          targetValue: z
            .number()
            .int()
            .min(0)
            .max(1_000_000_000)
            .nullable()
            .optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabExperiment({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateExperiment: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(3).max(280).optional(),
          hypothesis: z.string().trim().min(3).max(20_000).optional(),
          successMetric: z.string().trim().max(280).nullable().optional(),
          targetValue: z
            .number()
            .int()
            .min(0)
            .max(1_000_000_000)
            .nullable()
            .optional(),
          currentValue: z.number().int().min(0).max(1_000_000_000).optional(),
          status: z
            .enum(["planned", "running", "review", "complete"])
            .optional(),
          result: z.string().trim().max(20_000).nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabExperiment({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    createTask: teamMemberProcedure
      .input(
        z.object({
          problemId: z.number().int().positive().nullable().optional(),
          ideaId: z.number().int().positive().nullable().optional(),
          interviewId: z.number().int().positive().nullable().optional(),
          experimentId: z.number().int().positive().nullable().optional(),
          title: z.string().trim().min(3).max(280),
          description: z.string().trim().max(20_000).optional(),
          status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
          priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
          dueDate: z.date().nullable().optional(),
          assigneeUserId: z.number().int().positive().nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabTask({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateTask: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          problemId: z.number().int().positive().nullable().optional(),
          ideaId: z.number().int().positive().nullable().optional(),
          interviewId: z.number().int().positive().nullable().optional(),
          experimentId: z.number().int().positive().nullable().optional(),
          title: z.string().trim().min(3).max(280).optional(),
          description: z.string().trim().max(20_000).nullable().optional(),
          status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
          priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
          dueDate: z.date().nullable().optional(),
          assigneeUserId: z.number().int().positive().nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabTask({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    saveConsultation: teamMemberProcedure
      .input(
        consultationFieldsSchema.extend({
          ideaId: z.number().int().positive(),
          id: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        consultationService.saveConsultation({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    deleteConsultation: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        consultationService.deleteConsultation(ctx.activeBoardId, input.id)
      ),
    consultationToTask: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        consultationService.consultationToTask(
          ctx.activeBoardId,
          input.id,
          ctx.user.id
        )
      ),
    suggestConsultationQuestions: teamMemberProcedure
      .input(
        z.object({
          ideaId: z.number().int().positive(),
          goal: z.string().max(5000),
          consultant: z.string().max(280),
          existingQuestions: z.array(z.string().max(2000)).max(60),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const data = await ideaLab.getIdeaLabOverview(ctx.activeBoardId);
        const idea = data.ideas.find(item => item.id === input.ideaId);
        if (!idea)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الفكرة غير موجودة في هذه اللوحة",
          });
        const setting = await ideaLab.getUserAiSetting(ctx.user.id);
        if (!setting)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "أضف مفتاح OpenAI في إعدادات حسابك أولًا",
          });
        return {
          questions: await suggestConsultationQuestions({
            apiKey: decryptPersonalApiKey(setting.encryptedApiKey),
            model: setting.model,
            context: JSON.stringify({
              idea,
              problem: data.problems.find(item => item.id === idea.problemId),
              goal: input.goal,
              consultant: input.consultant,
              evidence: data.captures
                .filter(
                  item => item.ideaId === idea.id && item.status !== "archived"
                )
                .slice(0, 8)
                .map(item => ({
                  title: item.title,
                  content: item.content?.slice(0, 1000),
                })),
              sources: data.sources
                .filter(item => item.ideaId === idea.id)
                .slice(0, 8)
                .map(item => ({
                  title: item.title,
                  notes: item.notes?.slice(0, 1000),
                })),
              existingQuestions: input.existingQuestions,
            }),
          }),
        };
      }),
    createSubtask: teamMemberProcedure
      .input(
        z.object({
          taskId: z.number().int().positive(),
          title: z.string().trim().min(1).max(280),
          description: z.string().trim().max(20_000).nullable().optional(),
          status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
          assigneeUserId: z.number().int().positive().nullable().optional(),
          dueDate: z.date().nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabSubtask({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateSubtask: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(1).max(280).optional(),
          description: z.string().trim().max(20_000).nullable().optional(),
          status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
          assigneeUserId: z.number().int().positive().nullable().optional(),
          dueDate: z.date().nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabSubtask({ ...input, boardId: ctx.activeBoardId })
      ),
    deleteSubtask: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabSubtask(ctx.activeBoardId, input.id)
      ),
    createCapture: teamMemberProcedure
      .input(
        z.object({
          ideaId: z.number().int().positive().nullable().optional(),
          captureType: z
            .enum([
              "problem",
              "idea",
              "link",
              "note",
              "feedback",
              "statistic",
              "competitor",
            ])
            .optional(),
          title: z.string().trim().min(2).max(500),
          content: z.string().trim().max(50_000).optional(),
          url: z.string().trim().url().max(2048).nullable().optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.createIdeaLabCapture({
          ...input,
          boardId: ctx.activeBoardId,
          userId: ctx.user.id,
        })
      ),
    updateCapture: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          ideaId: z.number().int().positive().nullable().optional(),
          captureType: z
            .enum([
              "problem",
              "idea",
              "link",
              "note",
              "feedback",
              "statistic",
              "competitor",
            ])
            .optional(),
          title: z.string().trim().min(2).max(500).optional(),
          content: z.string().trim().max(50_000).nullable().optional(),
          url: z.string().trim().url().max(2048).nullable().optional(),
          status: z.enum(["inbox", "attached", "archived"]).optional(),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.updateIdeaLabCapture({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    deleteProblem: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabProblem(ctx.activeBoardId, input.id)
      ),
    deleteIdea: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabIdea(ctx.activeBoardId, input.id)
      ),
    deleteSource: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabSource(ctx.activeBoardId, input.id)
      ),
    deleteInterview: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabInterview(ctx.activeBoardId, input.id)
      ),
    deleteExperiment: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabExperiment(ctx.activeBoardId, input.id)
      ),
    deleteTask: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabTask(ctx.activeBoardId, input.id)
      ),
    deleteCapture: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.deleteIdeaLabCapture(ctx.activeBoardId, input.id)
      ),
    aiSettings: protectedProcedure.query(async ({ ctx }) => {
      const setting = await ideaLab.getUserAiSetting(ctx.user.id);
      return setting
        ? {
            configured: true as const,
            provider: setting.provider,
            model: setting.model,
            lastFour: setting.apiKeyLastFour,
          }
        : { configured: false as const, provider: "openai" as const };
    }),
    saveAiSettings: protectedProcedure
      .input(
        z.object({
          apiKey: z.string().trim().min(20).max(300),
          model: z.string().trim().min(3).max(120).default("gpt-4.1-mini"),
        })
      )
      .mutation(({ input, ctx }) =>
        ideaLab.saveUserAiSetting({
          userId: ctx.user.id,
          encryptedApiKey: encryptPersonalApiKey(input.apiKey),
          apiKeyLastFour: input.apiKey.slice(-4),
          model: input.model,
        })
      ),
    deleteAiSettings: protectedProcedure.mutation(({ ctx }) =>
      ideaLab.deleteUserAiSetting(ctx.user.id)
    ),
    analyzeSource: teamMemberProcedure
      .input(z.object({ sourceId: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        const source = await ideaLab.getIdeaLabSource(
          ctx.activeBoardId,
          input.sourceId
        );
        const setting = await ideaLab.getUserAiSetting(ctx.user.id);
        if (!setting)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "أضف مفتاح OpenAI في إعدادات حسابك أولًا",
          });
        let extractedText = source.extractedText;
        if (!extractedText) {
          try {
            extractedText = (await extractPublicSource(source.url)).text;
          } catch (error) {
            if (!source.notes?.trim())
              throw new TRPCError({
                code: "BAD_REQUEST",
                message:
                  error instanceof Error
                    ? `${error.message}. الصق نص المقطع أو ملاحظاتك ثم حاول مجددًا.`
                    : "تعذر قراءة المصدر. الصق نص المقطع أو ملاحظاتك ثم حاول مجددًا.",
              });
          }
        }
        try {
          const summary = await summarizeWithOpenAi({
            apiKey: decryptPersonalApiKey(setting.encryptedApiKey),
            model: setting.model,
            url: source.url,
            title: source.title,
            notes: source.notes,
            extractedText,
            entityKind: source.ideaId
              ? "idea"
              : source.problemId
                ? "problem"
                : "source",
          });
          return ideaLab.saveIdeaLabSourceAnalysis({
            boardId: ctx.activeBoardId,
            sourceId: source.id,
            userId: ctx.user.id,
            extractedText,
            summary,
            status: "draft",
          });
        } catch (error) {
          await ideaLab.saveIdeaLabSourceAnalysis({
            boardId: ctx.activeBoardId,
            sourceId: source.id,
            userId: ctx.user.id,
            extractedText,
            status: "failed",
          });
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "تعذر تحليل المصدر باستخدام حسابك",
          });
        }
      }),
    approveSourceAnalysis: teamMemberProcedure
      .input(z.object({ sourceId: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        ideaLab.approveIdeaLabSourceAnalysis(ctx.activeBoardId, input.sourceId)
      ),
  }),
  workspace: router({
    overview: boardProcedure.query(({ ctx }) =>
      db.getWorkspaceData(ctx.activeBoardId, ctx.user.id)
    ),
    notifications: boardProcedure
      .input(z.object({ unreadOnly: z.boolean().default(false) }))
      .query(({ input, ctx }) =>
        notificationService.listNotifications(
          ctx.user.id,
          ctx.activeBoardId,
          input.unreadOnly
        )
      ),
    markNotificationRead: boardProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        notificationService.markNotificationRead(
          input.id,
          ctx.user.id,
          ctx.activeBoardId
        )
      ),
    markAllNotificationsRead: boardProcedure.mutation(({ ctx }) =>
      notificationService.markAllNotificationsRead(
        ctx.user.id,
        ctx.activeBoardId
      )
    ),
    browserPushConfig: protectedProcedure.query(({ ctx }) =>
      notificationService.getBrowserPushConfig(ctx.user.id)
    ),
    saveBrowserPushSubscription: protectedProcedure
      .input(
        z.object({
          endpoint: z.string().url().max(512),
          p256dh: z.string().min(20).max(255),
          auth: z.string().min(8).max(255),
          expirationTime: z.number().nullable().optional(),
          enabledTypes: z
            .array(z.enum(notificationTypes))
            .max(notificationTypes.length),
        })
      )
      .mutation(({ input, ctx }) =>
        notificationService.saveBrowserPushSubscription({
          ...input,
          userId: ctx.user.id,
        })
      ),
    updateBrowserPushTypes: protectedProcedure
      .input(
        z.object({
          endpoint: z.string().url().max(512),
          enabledTypes: z
            .array(z.enum(notificationTypes))
            .max(notificationTypes.length),
        })
      )
      .mutation(({ input, ctx }) =>
        notificationService.updateBrowserPushTypes(
          ctx.user.id,
          input.endpoint,
          input.enabledTypes
        )
      ),
    removeBrowserPushSubscription: protectedProcedure
      .input(z.object({ endpoint: z.string().url().max(512) }))
      .mutation(({ input, ctx }) =>
        notificationService.removeBrowserPushSubscription(
          ctx.user.id,
          input.endpoint
        )
      ),
    invitationByToken: publicProcedure
      .input(z.object({ token: z.string().min(12).max(64) }))
      .query(({ input }) => db.getInvitationByToken(input.token)),
    acceptInvitation: protectedProcedure
      .input(z.object({ token: z.string().min(12).max(64) }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await db.acceptTeamInvitation(input.token, ctx.user);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "تعذر قبول الدعوة",
          });
        }
      }),
    invitations: managerProcedure.query(({ ctx }) =>
      db.listTeamInvitations(ctx.user.id)
    ),
    teamAdministration: managerProcedure.query(({ ctx }) =>
      db.getBoardTeamAdministration(ctx.activeBoardId)
    ),
    updateTeamMemberAccess: managerProcedure
      .input(
        z.object({
          memberId: z.number().int().positive(),
          accessRole: z.enum(["manager", "member", "viewer"]),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateBoardMemberAccess({
          ...input,
          boardId: ctx.activeBoardId,
          actingUserId: ctx.user.id,
        })
      ),
    updateTeamMemberProjectAccess: managerProcedure
      .input(
        z.object({
          memberId: z.number().int().positive(),
          projectAccess: z.enum(["all", "selected"]),
          allowedProjectIds: z
            .array(z.number().int().positive())
            .max(500)
            .refine(ids => new Set(ids).size === ids.length, {
              message: "لا يمكن تكرار المشروع نفسه",
            }),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateTeamMemberProjectAccess({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    setTeamMemberActive: managerProcedure
      .input(
        z.object({
          memberId: z.number().int().positive(),
          active: z.boolean(),
        })
      )
      .mutation(({ input, ctx }) =>
        db.setBoardMemberActive({
          ...input,
          boardId: ctx.activeBoardId,
          actingUserId: ctx.user.id,
        })
      ),
    reissueTeamInvitation: managerProcedure
      .input(z.object({ memberId: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.reissueTeamInvitation({
          memberId: input.memberId,
          boardId: ctx.activeBoardId,
          invitedByUserId: ctx.user.id,
        })
      ),
    deleteTeamMember: managerProcedure
      .input(z.object({ memberId: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.deleteTeamMember({
          memberId: input.memberId,
          boardId: ctx.activeBoardId,
          actingUserId: ctx.user.id,
        })
      ),
    inviteMember: managerProcedure
      .input(
        z.object({
          name: z.string().min(2).max(160),
          teamRole: z.string().min(2).max(160),
          email: z.string().email(),
          accessRole: z.enum(["manager", "member", "viewer"]).default("member"),
          projectAccess: z.enum(["all", "selected"]).default("all"),
          allowedProjectIds: z
            .array(z.number().int().positive())
            .max(500)
            .default([]),
        })
      )
      .mutation(({ input, ctx }) =>
        db.createTeamInvitation(input, ctx.user.id)
      ),
    teamWorkload: boardProcedure.query(({ ctx }) =>
      db.getTeamWorkload(ctx.activeBoardId, ctx.user.id)
    ),
    reportSummary: boardProcedure.query(({ ctx }) =>
      db.getReportSummary(ctx.activeBoardId, ctx.user.id)
    ),
    updateBoardModules: managerProcedure
      .input(
        z.object({
          enabledModules: z
            .array(z.enum(boardModules))
            .max(boardModules.length)
            .refine(items => new Set(items).size === items.length),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateBoardModules(ctx.activeBoardId, input.enabledModules)
      ),
    updateBoardPresentationSections: managerProcedure
      .input(
        z.object({
          presentationSections: z
            .array(z.enum(presentationSections))
            .min(1)
            .max(presentationSections.length)
            .refine(items => new Set(items).size === items.length),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateBoardPresentationSections(
          ctx.activeBoardId,
          input.presentationSections
        )
      ),
    researchFeed: boardProcedure.query(({ ctx }) =>
      db.getResearchFeed(ctx.activeBoardId, ctx.user.id)
    ),
    createResearchInterest: teamMemberProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(180),
          keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(40),
        })
      )
      .mutation(({ input, ctx }) =>
        db.createResearchInterest({
          ...input,
          boardId: ctx.activeBoardId,
          createdByUserId: ctx.user.id,
        })
      ),
    updateResearchInterest: managerProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(2).max(180),
          keywords: z.array(z.string().trim().min(2).max(100)).min(1).max(40),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateResearchInterest({ ...input, boardId: ctx.activeBoardId })
      ),
    setResearchInterestActive: managerProcedure
      .input(z.object({ id: z.number().int().positive(), active: z.boolean() }))
      .mutation(({ input, ctx }) =>
        db.setResearchInterestActive({
          ...input,
          boardId: ctx.activeBoardId,
        })
      ),
    deleteResearchInterest: managerProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.deleteResearchInterest(input.id, ctx.activeBoardId)
      ),
    refreshResearchInterest: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.refreshResearchInterest(input.id, ctx.activeBoardId)
      ),
    refreshResearchFeed: managerProcedure.mutation(({ ctx }) =>
      db.refreshBoardResearchFeed(ctx.activeBoardId)
    ),
    linkResearchFeedItem: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          projectId: z.number().int().positive().nullable(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireResearchFeedItemAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.id
        );
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        return db.linkResearchFeedItemToProject({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    saveResearchFeedTranslations: teamMemberProcedure
      .input(
        z.object({
          translations: z
            .array(
              z.object({
                id: z.number().int().positive(),
                abstractArabic: z.string().trim().min(20).max(20_000),
              })
            )
            .min(1)
            .max(20)
            .refine(
              items =>
                new Set(items.map(item => item.id)).size === items.length,
              { message: "لا يمكن تكرار الخلاصة نفسها" }
            ),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await Promise.all(
          input.translations.map(translation =>
            requireResearchFeedItemAccess(
              ctx.user.id,
              ctx.activeBoardId,
              translation.id
            )
          )
        );
        return db.saveResearchFeedArabicTranslations({
          translations: input.translations,
          boardId: ctx.activeBoardId,
          translatedByUserId: ctx.user.id,
        });
      }),
    createAnnualGoal: managerProcedure
      .input(
        z.object({
          title: z.string().trim().min(2).max(240),
          theme: z.string().trim().min(2).max(160),
          year: z.number().int().min(2000).max(2100),
          ownerMemberId: z.number().int().positive(),
        })
      )
      .mutation(({ input, ctx }) =>
        db.createAnnualGoal({ ...input, boardId: ctx.activeBoardId })
      ),
    updateAnnualGoal: managerProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(2).max(240),
          theme: z.string().trim().min(2).max(160),
          year: z.number().int().min(2000).max(2100),
          ownerMemberId: z.number().int().positive(),
          status: z.enum(["on_track", "attention", "at_risk", "complete"]),
        })
      )
      .mutation(({ input, ctx }) =>
        db.updateAnnualGoal({ ...input, boardId: ctx.activeBoardId })
      ),
    deleteAnnualGoal: managerProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input, ctx }) =>
        db.deleteAnnualGoal(input.id, ctx.activeBoardId)
      ),
    createProject: teamMemberProcedure
      .input(
        z
          .object({
            title: z.string().min(2).max(240),
            summary: z.string().max(1500).optional(),
            annualGoalId: z.number().int().nullable().optional(),
            ownerMemberId: z.number().int(),
            responsibleMemberIds: z
              .array(z.number().int().positive())
              .min(1)
              .max(100)
              .refine(ids => new Set(ids).size === ids.length, {
                message: "لا يمكن تكرار المسؤول نفسه",
              })
              .optional(),
            startDate: z.date(),
            endDate: z.date().nullable().optional(),
            status: projectStatus,
          })
          .refine(input => !input.endDate || input.endDate >= input.startDate, {
            message: "تاريخ نهاية المشروع يجب أن يكون بعد تاريخ البداية",
            path: ["endDate"],
          })
      )
      .mutation(({ input, ctx }) =>
        db.createProject({
          ...input,
          boardId: ctx.activeBoardId,
          createdByUserId: ctx.user.id,
        })
      ),
    createLessonLearned: teamMemberProcedure
      .input(
        z.object({
          title: z.string().trim().min(2).max(240),
          projectId: z.number().int().positive(),
          category: z.enum(["success", "challenge", "improvement", "risk"]),
          lesson: z.string().trim().min(2).max(5000),
          recommendation: z.string().trim().max(5000).optional(),
          lessonDate: z.date(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        return db.createLessonLearned({
          ...input,
          boardId: ctx.activeBoardId,
          createdByUserId: ctx.user.id,
        });
      }),
    updateLessonLearned: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(2).max(240),
          projectId: z.number().int().positive(),
          category: z.enum(["success", "challenge", "improvement", "risk"]),
          lesson: z.string().trim().min(2).max(5000),
          recommendation: z.string().trim().max(5000).optional(),
          lessonDate: z.date(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireLessonAccess(ctx.user.id, ctx.activeBoardId, input.id);
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        return db.updateLessonLearned({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    deleteLessonLearned: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        await requireLessonAccess(ctx.user.id, ctx.activeBoardId, input.id);
        return db.deleteLessonLearned(input.id, ctx.activeBoardId);
      }),
    createCalendarEvent: teamMemberProcedure
      .input(
        z.object({
          title: z.string().trim().min(2).max(240),
          projectId: z.number().int().positive().nullable().optional(),
          eventDate: z.date(),
          location: z.string().trim().max(320).nullable().optional(),
          notes: z.string().trim().max(4000).nullable().optional(),
          type: z.enum([
            "meeting",
            "delivery",
            "launch",
            "workshop",
            "review",
            "activity",
            "flight",
            "stay",
            "transport",
            "meal",
          ]),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        return db.createCalendarEvent({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    updateCalendarEvent: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          title: z.string().trim().min(2).max(240),
          projectId: z.number().int().positive().nullable().optional(),
          eventDate: z.date(),
          location: z.string().trim().max(320).nullable().optional(),
          notes: z.string().trim().max(4000).nullable().optional(),
          type: z.enum([
            "meeting",
            "delivery",
            "launch",
            "workshop",
            "review",
            "activity",
            "flight",
            "stay",
            "transport",
            "meal",
          ]),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireCalendarEventAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.id
        );
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        const result = await db.updateCalendarEvent({
          ...input,
          boardId: ctx.activeBoardId,
        });
        await bestEffortNotification("reschedule launch reminder", () =>
          notificationService.clearLaunchReminderNotifications(
            input.id,
            ctx.activeBoardId
          )
        );
        return result;
      }),
    deleteCalendarEvent: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        await requireCalendarEventAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.id
        );
        return db.deleteCalendarEvent(input.id, ctx.activeBoardId);
      }),
    createTask: teamMemberProcedure
      .input(
        z
          .object({
            title: z.string().min(2).max(240),
            description: z.string().max(5000).optional(),
            projectId: z.number().int().nullable().optional(),
            assigneeMemberId: z.number().int().nullable().optional(),
            assigneeMemberIds: z
              .array(z.number().int().positive())
              .max(20)
              .optional(),
            startDate: z.date().nullable().optional(),
            dueDate: z.date().nullable().optional(),
            priority: z.enum(["urgent", "high", "medium", "low"]),
            status: taskStatus,
            parentTaskId: z.number().int().nullable().optional(),
          })
          .refine(
            input =>
              !input.startDate ||
              !input.dueDate ||
              input.dueDate >= input.startDate,
            {
              message: "الموعد النهائي يجب أن يكون بعد تاريخ البداية",
              path: ["dueDate"],
            }
          )
      )
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        if (input.parentTaskId)
          await requireTaskAccess(
            ctx.user.id,
            ctx.activeBoardId,
            input.parentTaskId
          );
        const result = await db.createTask({
          ...input,
          boardId: ctx.activeBoardId,
        });
        await bestEffortNotification("notify task assignment", () =>
          notificationService.notifyTaskCreated(
            result.id,
            ctx.activeBoardId,
            ctx.user.id
          )
        );
        return result;
      }),
    updateTask: teamMemberProcedure
      .input(
        z
          .object({
            id: z.number().int().positive(),
            title: z.string().trim().min(2).max(240),
            description: z.string().max(5000).optional(),
            projectId: z.number().int().nullable().optional(),
            assigneeMemberId: z.number().int().nullable().optional(),
            assigneeMemberIds: z
              .array(z.number().int().positive())
              .max(20)
              .optional(),
            startDate: z.date().nullable().optional(),
            dueDate: z.date().nullable().optional(),
            priority: z.enum(["urgent", "high", "medium", "low"]),
            status: taskStatus,
          })
          .refine(
            input =>
              !input.startDate ||
              !input.dueDate ||
              input.dueDate >= input.startDate,
            {
              message: "الموعد النهائي يجب أن يكون بعد تاريخ البداية",
              path: ["dueDate"],
            }
          )
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.id);
        await requireProjectAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.projectId
        );
        const before = await bestEffortNotification(
          "read task notification snapshot",
          () =>
            notificationService.getTaskNotificationSnapshot(
              input.id,
              ctx.activeBoardId
            )
        );
        const result = await db.updateTask({
          ...input,
          boardId: ctx.activeBoardId,
        });
        if (before)
          await bestEffortNotification("notify task update", () =>
            notificationService.notifyTaskUpdated(
              before,
              ctx.activeBoardId,
              ctx.user.id
            )
          );
        return result;
      }),
    deleteTask: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.id);
        return db.deleteTask(input.id, ctx.activeBoardId);
      }),
    assignTask: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int(),
          assigneeMemberId: z.number().int().nullable(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.id);
        const before = await bestEffortNotification(
          "read assignment notification snapshot",
          () =>
            notificationService.getTaskNotificationSnapshot(
              input.id,
              ctx.activeBoardId
            )
        );
        const result = await db.assignTask(
          input.id,
          input.assigneeMemberId,
          ctx.activeBoardId
        );
        if (before)
          await bestEffortNotification("notify task assignment update", () =>
            notificationService.notifyTaskUpdated(
              before,
              ctx.activeBoardId,
              ctx.user.id
            )
          );
        return result;
      }),
    createTaskChecklistItem: teamMemberProcedure
      .input(
        z.object({
          taskId: z.number().int().positive(),
          title: z.string().trim().min(1).max(240),
          assigneeMemberId: z.number().int().positive().nullable().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.createTaskChecklistItem({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    updateTaskChecklistItem: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          taskId: z.number().int().positive(),
          title: z.string().trim().min(1).max(240),
          assigneeMemberId: z.number().int().positive().nullable().optional(),
          isComplete: z.boolean(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.updateTaskChecklistItem({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    deleteTaskChecklistItem: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          taskId: z.number().int().positive(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.deleteTaskChecklistItem({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    createTaskInterview: teamMemberProcedure
      .input(
        taskInterviewInput.extend({
          taskId: z.number().int().positive(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.createTaskInterview({
          ...input,
          boardId: ctx.activeBoardId,
          createdByUserId: ctx.user.id,
        });
      }),
    updateTaskInterview: teamMemberProcedure
      .input(
        taskInterviewInput.extend({
          id: z.number().int().positive(),
          taskId: z.number().int().positive(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.updateTaskInterview({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    deleteTaskInterview: teamMemberProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          taskId: z.number().int().positive(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        return db.deleteTaskInterview({
          ...input,
          boardId: ctx.activeBoardId,
        });
      }),
    updateTaskStatus: teamMemberProcedure
      .input(z.object({ id: z.number().int(), status: taskStatus }))
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.id);
        const result = await db.updateTaskStatus(
          input.id,
          input.status,
          ctx.activeBoardId
        );
        if (input.status === "complete")
          await bestEffortNotification("clear completed task reminders", () =>
            notificationService.clearTaskReminderNotifications(
              input.id,
              ctx.activeBoardId
            )
          );
        return result;
      }),
    updateTaskSupport: teamMemberProcedure
      .input(
        z
          .object({
            id: z.number().int().positive(),
            needsSupport: z.boolean(),
            supportRequest: z.string().trim().max(2000).optional(),
          })
          .refine(
            input =>
              !input.needsSupport || Boolean(input.supportRequest?.trim()),
            {
              message: "اكتب نوع الدعم المطلوب",
              path: ["supportRequest"],
            }
          )
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.id);
        const result = await db.updateTaskSupport({
          ...input,
          boardId: ctx.activeBoardId,
        });
        if (input.needsSupport)
          await bestEffortNotification("notify support request", () =>
            notificationService.notifySupportRequested(
              input.id,
              ctx.activeBoardId,
              ctx.user.id
            )
          );
        return result;
      }),
    addTaskComment: teamMemberProcedure
      .input(
        z.object({
          taskId: z.number().int(),
          body: z.string().trim().min(1).max(3000),
          replyToCommentId: z.number().int().positive().nullable().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireTaskAccess(ctx.user.id, ctx.activeBoardId, input.taskId);
        const result = await db.addTaskComment({
          ...input,
          authorUserId: ctx.user.id,
          boardId: ctx.activeBoardId,
        });
        await bestEffortNotification("notify task comment", () =>
          notificationService.notifyTaskComment(
            result.id,
            input.taskId,
            ctx.activeBoardId,
            ctx.user.id,
            input.body,
            input.replyToCommentId
          )
        );
        return result;
      }),
    updateTaskComment: boardProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          body: z.string().trim().min(1).max(3000),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const canModerate =
          ctx.user.role === "admin" ||
          ctx.user.role === "manager" ||
          (await db.hasBoardRole(ctx.user.id, ["manager"], ctx.activeBoardId));
        const result = await db.updateTaskComment({
          ...input,
          boardId: ctx.activeBoardId,
          actingUserId: ctx.user.id,
          canModerate,
        });
        await bestEffortNotification(
          "notify edited task comment mentions",
          () =>
            notificationService.notifyTaskComment(
              input.id,
              result.taskId,
              ctx.activeBoardId,
              ctx.user.id,
              input.body,
              null,
              result.previousBody
            )
        );
        return { success: true as const };
      }),
    addDeliverableComment: teamMemberProcedure
      .input(
        z.object({
          deliverableId: z.number().int(),
          body: z.string().min(1).max(3000),
        })
      )
      .mutation(async ({ input, ctx }) => {
        await requireDeliverableAccess(
          ctx.user.id,
          ctx.activeBoardId,
          input.deliverableId
        );
        return db.addDeliverableComment({
          ...input,
          authorUserId: ctx.user.id,
          boardId: ctx.activeBoardId,
        });
      }),
    updateProjectStatus: teamMemberProcedure
      .input(z.object({ id: z.number().int(), status: projectStatus }))
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(ctx.user.id, ctx.activeBoardId, input.id);
        return db.updateProjectStatus(
          input.id,
          input.status,
          ctx.activeBoardId
        );
      }),
    updateProject: teamMemberProcedure
      .input(
        z
          .object({
            id: z.number().int().positive(),
            title: z.string().trim().min(2).max(240),
            summary: z.string().max(1500).optional(),
            annualGoalId: z.number().int().nullable().optional(),
            ownerMemberId: z.number().int().positive(),
            responsibleMemberIds: z
              .array(z.number().int().positive())
              .min(1)
              .max(100)
              .refine(ids => new Set(ids).size === ids.length, {
                message: "لا يمكن تكرار المسؤول نفسه",
              }),
            startDate: z.date(),
            endDate: z.date().nullable().optional(),
            status: projectStatus,
          })
          .refine(input => !input.endDate || input.endDate >= input.startDate, {
            message: "تاريخ نهاية المشروع يجب أن يكون بعد تاريخ البداية",
            path: ["endDate"],
          })
      )
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(ctx.user.id, ctx.activeBoardId, input.id);
        return db.updateProject({ ...input, boardId: ctx.activeBoardId });
      }),
    deleteProject: teamMemberProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        await requireProjectAccess(ctx.user.id, ctx.activeBoardId, input.id);
        return db.deleteProject(input.id, ctx.activeBoardId);
      }),
  }),
});

export type AppRouter = typeof appRouter;
