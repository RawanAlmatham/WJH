import BoardManagementLink from "@/components/BoardManagementLink";
import BoardAssistant from "@/components/BoardAssistant";
import { BrandLogo } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  BookOpen,
  CalendarDays,
  Check,
  ChartNoAxesCombined,
  Dumbbell,
  ExternalLink,
  Leaf,
  Loader2,
  LockKeyhole,
  Menu,
  NotebookPen,
  Pencil,
  Plus,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  FITNESS_MAX_MINUTES,
  fitnessDays,
  fitnessSummary,
  fitnessWeekday,
  lastSets,
} from "@shared/fitness";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";

type Overview = inferRouterOutputs<AppRouter>["fitness"]["overview"];
type Day = Overview["days"][number];
type Routine = Overview["routines"][number];
type Log = Overview["logs"][number];
type Page = "today" | "schedule" | "workout" | "progress" | "library";
type SetRow = {
  exerciseId: number | null;
  name: string;
  weightKg: string;
  reps: string;
  done: boolean;
};
type Props = {
  user: { id: number; name?: string | null };
  board: { id: number; name: string; membershipRole: string };
  boards: Array<{ id: number; name: string }>;
  switchingBoard: boolean;
  onSelectBoard: (id: number) => void;
};

const pages: Array<{
  key: Page;
  label: string;
  icon: typeof Sun;
  title: string;
  subtitle: string;
}> = [
  {
    key: "today",
    label: "اليوم",
    icon: Sun,
    title: "حركتك اليوم",
    subtitle: "نشاط واحد واضح، وتقدّم على راحتك.",
  },
  {
    key: "schedule",
    label: "جدولي",
    icon: CalendarDays,
    title: "جدولك الأسبوعي",
    subtitle: "اختر يومًا لتغيير نشاطه أو تسجيل اكتماله.",
  },
  {
    key: "workout",
    label: "التمرين",
    icon: Dumbbell,
    title: "جلسة التمرين",
    subtitle: "سجّل ما نفّذته فعليًا من أوزان وتكرارات.",
  },
  {
    key: "progress",
    label: "التقدم",
    icon: ChartNoAxesCombined,
    title: "تقدّمك بهدوء",
    subtitle: "سجل واضح لما أنجزته، بدون مقارنة مع أحد.",
  },
  {
    key: "library",
    label: "المكتبة",
    icon: BookOpen,
    title: "مكتبة التمارين",
    subtitle: "اجمع التمارين والروابط التي تناسب روتينك.",
  },
];
const control =
  "w-full rounded-lg border border-[#DEDFDC] bg-white px-3 py-2 text-sm";
const card = "rounded-2xl border border-[#E8E5DF] bg-white p-5";
const chip =
  "inline-flex items-center gap-1 rounded-full bg-[#E9EDF7] px-3 py-1 text-xs text-[#1E3A8A]";
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ar-SA", { calendar: "gregory", ...options }).format(
    new Date(date + "T12:00:00")
  );
const minutesLabel = (m: number) => (m ? `${m} دقيقة` : "راحة");
const clampMinutes = (v: string) =>
  Math.max(0, Math.min(FITNESS_MAX_MINUTES, Math.round(Number(v) || 0)));
const optionalNumber = (v: string) => (v.trim() === "" ? null : Number(v));

function DayIcon({ day }: { day: Pick<Day, "minutes" | "routineId"> }) {
  const Icon = day.routineId ? Dumbbell : day.minutes ? Activity : Leaf;
  return <Icon className="size-5 text-[#1E3A8A]" aria-hidden="true" />;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      {label}
      <div className="mt-2">{children}</div>
    </label>
  );
}

export default function FitnessBoard({
  user,
  board,
  boards,
  switchingBoard,
  onSelectBoard,
}: Props) {
  const utils = trpc.useUtils();
  const query = trpc.fitness.overview.useQuery();
  const canEdit = board.membershipRole !== "viewer";
  const [page, setPage] = useState<Page>("today");
  const [mobile, setMobile] = useState(false);
  const refresh = () => utils.fitness.overview.invalidate();
  const onError = (e: { message: string }) => {
    toast.error(e.message);
    void refresh();
  };
  const data = query.data;
  const current = pages.find(p => p.key === page)!;
  function go(next: Page) {
    setPage(next);
    setMobile(false);
    window.scrollTo({ top: 0 });
  }
  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F5F2EE] text-[#1F2328] md:grid md:grid-cols-[220px_minmax(0,1fr)]"
    >
      <aside
        className={`${mobile ? "block" : "hidden"} border-l border-[#E8E5DF] bg-white p-5 md:block`}
      >
        <BrandLogo tagline />
        <label className="mt-8 block text-xs text-[#77786F]">
          لوحاتي
          <select
            aria-label="اختيار اللوحة"
            className={control + " mt-2"}
            value={board.id}
            disabled={switchingBoard}
            onChange={e => onSelectBoard(Number(e.target.value))}
          >
            {boards.map(b => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label="أقسام لياقتي" className="mt-5 space-y-1">
          {pages.map(p => (
            <button
              key={p.key}
              type="button"
              aria-current={page === p.key ? "page" : undefined}
              onClick={() => go(p.key)}
              className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm ${page === p.key ? "bg-[#E9EDF7] text-[#1E3A8A]" : "text-[#4E534E] hover:bg-[#F5F2EE]"}`}
            >
              <p.icon className="size-4" aria-hidden="true" />
              {p.label}
            </button>
          ))}
        </nav>
        <a
          href="/boards/new"
          className="mt-4 block px-3 text-sm text-[#1E3A8A]"
        >
          ＋ لوحة جديدة
        </a>
        <BoardManagementLink />
        <div className="mt-10 border-t pt-4 text-sm">
          {user.name}
          <p className="mt-3 flex items-center gap-2 text-xs text-[#7A2E5C]">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            سجلك وملاحظاتك الصحية خاصة بك
          </p>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-5xl p-5 sm:p-8">
        <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
          <div>
            <button
              aria-label="القائمة"
              onClick={() => setMobile(!mobile)}
              className="mb-2 md:hidden"
            >
              <Menu />
            </button>
            <p className="text-xs text-[#77786F]">
              {board.name}
              {data
                ? " · " +
                  dateLabel(data.today, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })
                : ""}
            </p>
            <h1 className="mt-2 text-2xl font-bold">{current.title}</h1>
            <p className="mt-2 text-sm text-[#77786F]">{current.subtitle}</p>
          </div>
          <BoardAssistant
            key={board.id}
            boardId={board.id}
            boardName={board.name}
            canEdit={canEdit}
            onSaved={refresh}
          />
        </header>
        {!canEdit && (
          <p className="mb-5 rounded-xl bg-white p-4 text-sm text-[#62635F]">
            حسابك مشاهد في هذه اللوحة، فالتسجيل والتعديل غير متاحين.
          </p>
        )}
        {query.isLoading ? (
          <div className="py-16">
            <Loader2 className="mx-auto animate-spin" />
          </div>
        ) : query.error || !data ? (
          <div role="alert" className="rounded-xl bg-white p-5">
            {query.error?.message ?? "تعذر تحميل اللوحة"}
            <Button
              onClick={() => query.refetch()}
              variant="outline"
              className="mr-3"
            >
              حاول مجددًا
            </Button>
          </div>
        ) : (
          <Screens
            page={page}
            go={go}
            data={data}
            canEdit={canEdit}
            refresh={refresh}
            onError={onError}
          />
        )}
        <footer className="mt-10 flex flex-wrap justify-between gap-2 border-t border-[#E8E5DF] pt-4 text-xs text-[#77786F]">
          <span>لياقتي · قالب شخصي داخل وجهة</span>
          <span>جدولك يتغير، وسجلك يبقى. ليست بديلًا عن رأي مختص.</span>
        </footer>
      </main>
    </div>
  );
}

type ScreenProps = {
  page: Page;
  go: (page: Page) => void;
  data: Overview;
  canEdit: boolean;
  refresh: () => Promise<void>;
  onError: (e: { message: string }) => void;
};

function Screens(props: ScreenProps) {
  const { data } = props;
  const todayIndex = fitnessWeekday(data.today);
  const [selectedDay, setSelectedDay] = useState(todayIndex);
  const activeRoutines = data.routines.filter(r => !r.archived);
  const [routineId, setRoutineId] = useState<number | null>(
    data.days[todayIndex]?.routineId ?? activeRoutines[0]?.id ?? null
  );
  const shared = {
    ...props,
    todayIndex,
    selectedDay,
    setSelectedDay,
    routineId,
    setRoutineId,
  };
  if (props.page === "schedule") return <Schedule {...shared} />;
  if (props.page === "workout") return <Workout {...shared} />;
  if (props.page === "progress") return <Progress {...shared} />;
  if (props.page === "library") return <Library {...shared} />;
  return <Today {...shared} />;
}

type Shared = ScreenProps & {
  todayIndex: number;
  selectedDay: number;
  setSelectedDay: (day: number) => void;
  routineId: number | null;
  setRoutineId: (id: number | null) => void;
};

function WeekDots({ data }: { data: Overview }) {
  const count = data.week.filter(d => data.doneDates.includes(d)).length;
  return (
    <>
      <div className="mt-2 text-3xl font-bold text-[#1E3A8A]">
        {count} من 7 أيام
      </div>
      <div className="mt-4 flex justify-between gap-1">
        {data.week.map((date, i) => {
          const done = data.doneDates.includes(date);
          return (
            <div key={date} className="flex flex-col items-center gap-1">
              <span
                aria-label={`${fitnessDays[i]}: ${done ? "مكتمل" : "غير مكتمل"}`}
                className={`flex size-8 items-center justify-center rounded-full border ${done ? "border-[#1E3A8A] bg-[#1E3A8A] text-white" : "border-[#DEDFDC]"} ${date === data.today ? "ring-2 ring-[#7A2E5C]/40" : ""}`}
              >
                {done && <Check className="size-4" aria-hidden="true" />}
              </span>
              <span className="text-[10px] text-[#77786F]">
                {fitnessDays[i].replace("ال", "").slice(0, 4)}
              </span>
            </div>
          );
        })}
      </div>
      <div
        role="progressbar"
        aria-label="إنجاز الأسبوع"
        aria-valuemin={0}
        aria-valuemax={7}
        aria-valuenow={count}
        className="mt-4 h-2 overflow-hidden rounded-full bg-[#E9EDF7]"
      >
        <span
          className="block h-full rounded-full bg-[#1E3A8A]"
          style={{ width: `${(count / 7) * 100}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-[#77786F]">
        لكل نشاط وقته، والراحة جزء من الجدول.
      </p>
    </>
  );
}

function Today(props: Shared) {
  const { data, canEdit, go, todayIndex } = props;
  const day = data.days[todayIndex];
  const [logOpen, setLogOpen] = useState(false);
  const todayLogged = data.logs.some(l => l.date === data.today);
  const upcoming = [1, 2, 3].map(n => {
    const i = (todayIndex + n) % 7;
    return { index: i, day: data.days[i] };
  });
  const latest = data.logs[0];
  if (!day) return null;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 md:grid-cols-[1.3fr_1fr]">
        <section className={card + " bg-gradient-to-l from-white to-[#E9EDF7]"}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className={chip}>
                نشاط اليوم · {fitnessDays[todayIndex]}
              </span>
              <h2 className="mt-4 text-3xl font-bold break-words">
                {day.title}
              </h2>
              <p className="mt-2 text-sm text-[#62635F]">
                {minutesLabel(day.minutes)}
                {day.routineId
                  ? " · " +
                    (data.routines.find(r => r.id === day.routineId)?.name ??
                      "")
                  : " · الوقت يناسبك"}
              </p>
            </div>
            <span className="rounded-2xl bg-white p-3">
              <DayIcon day={day} />
            </span>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {day.routineId ? (
              <Button
                className="gap-2 bg-[#1E3A8A]"
                disabled={!canEdit}
                onClick={() => {
                  props.setRoutineId(day.routineId);
                  go("workout");
                }}
              >
                <Dumbbell className="size-4" />
                ابدأ الجلسة
              </Button>
            ) : (
              <Button
                className="gap-2 bg-[#1E3A8A]"
                disabled={!canEdit}
                onClick={() => setLogOpen(!logOpen)}
              >
                {todayLogged ? (
                  <Check className="size-4" />
                ) : (
                  <Plus className="size-4" />
                )}
                {todayLogged ? "سجّل نشاطًا آخر" : "تسجيل النشاط"}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                props.setSelectedDay(todayIndex);
                go("schedule");
              }}
            >
              تغيير النشاط
            </Button>
          </div>
        </section>
        <section className={card}>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">هذا الأسبوع</h3>
            <span className="text-xs text-[#77786F]">تقدّمك الشخصي</span>
          </div>
          <WeekDots data={data} />
        </section>
      </div>
      {logOpen && canEdit && (
        <QuickLog
          {...props}
          defaults={{ title: day.title, minutes: day.minutes || 30 }}
          onClose={() => setLogOpen(false)}
        />
      )}
      <div className="grid gap-5 md:grid-cols-2">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">القادم في جدولك</h2>
            <Button variant="ghost" size="sm" onClick={() => go("schedule")}>
              الجدول كامل
            </Button>
          </div>
          <div className={card + " py-2"}>
            {upcoming.map(({ index, day: d }) =>
              d ? (
                <div
                  key={index}
                  className="flex items-center justify-between gap-3 border-b border-[#E8E5DF] py-3 last:border-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-16 text-xs text-[#77786F]">
                      {fitnessDays[index]}
                    </span>
                    <div>
                      <strong className="block text-sm">{d.title}</strong>
                      <small className="text-xs text-[#77786F]">
                        {minutesLabel(d.minutes)}
                      </small>
                    </div>
                  </div>
                  <DayIcon day={d} />
                </div>
              ) : null
            )}
          </div>
        </section>
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">آخر نشاط</h2>
            <Button variant="ghost" size="sm" onClick={() => go("progress")}>
              السجل
            </Button>
          </div>
          <div className={card}>
            {latest ? (
              <>
                <span className={chip}>مكتمل</span>
                <h3 className="mt-3 font-semibold">{latest.title}</h3>
                <p className="mt-1 text-sm text-[#77786F]">
                  {latest.date === data.today
                    ? "اليوم"
                    : dateLabel(latest.date, {
                        weekday: "long",
                        day: "numeric",
                        month: "short",
                      })}{" "}
                  · {minutesLabel(latest.minutes)}
                </p>
                {latest.note && (
                  <p className="mt-3 text-sm break-words">{latest.note}</p>
                )}
              </>
            ) : (
              <p className="py-4 text-sm text-[#77786F]">
                سجلك جاهز. أول نشاط تسجله يظهر هنا.
              </p>
            )}
          </div>
        </section>
      </div>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#7A2E5C]/15 bg-white p-5">
        <div>
          <h3 className="font-semibold">كيف تشعر اليوم؟</h3>
          <p className="mt-1 text-xs text-[#77786F]">
            متابعة الراحة والانزعاج · اختيارية وخاصة بك
          </p>
        </div>
        <Button variant="outline" onClick={() => go("progress")}>
          تسجيل الشعور
        </Button>
      </section>
    </div>
  );
}

function QuickLog(
  props: Shared & {
    defaults: { title: string; minutes: number };
    onClose: () => void;
  }
) {
  const { data, refresh, onError, defaults, onClose } = props;
  const [title, setTitle] = useState(defaults.title);
  const [minutes, setMinutes] = useState(String(defaults.minutes));
  const [date, setDate] = useState(data.today);
  const [note, setNote] = useState("");
  const save = trpc.fitness.saveLog.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("حُفظ النشاط في سجلك");
      onClose();
    },
    onError,
  });
  const titles = Array.from(new Set(data.days.map(d => d.title)));
  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold">
          <NotebookPen className="size-4" />
          تسجيل سريع
        </h3>
        <Button variant="ghost" size="sm" aria-label="إغلاق" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <form
        className="mt-4 space-y-4"
        onSubmit={e => {
          e.preventDefault();
          save.mutate({
            date,
            title,
            minutes: clampMinutes(minutes),
            note,
            routineId: null,
            sets: [],
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="النشاط">
            <Input
              required
              maxLength={80}
              list="fitness-activity-names"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
            <datalist id="fitness-activity-names">
              {titles.map(t => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          <Field label="المدة · دقيقة">
            <Input
              type="number"
              min={0}
              max={FITNESS_MAX_MINUTES}
              required
              value={minutes}
              onChange={e => setMinutes(e.target.value)}
            />
          </Field>
          <Field label="اليوم">
            <Input
              type="date"
              max={data.today}
              required
              value={date}
              onChange={e => setDate(e.target.value)}
            />
          </Field>
        </div>
        <Field label="ملاحظة اختيارية">
          <Textarea
            maxLength={500}
            rows={2}
            placeholder="كيف كانت الجلسة؟"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          className="gap-2 bg-[#1E3A8A]"
          disabled={save.isPending || !title.trim()}
        >
          <Check className="size-4" />
          {save.isPending ? "جارٍ الحفظ…" : "حفظ النشاط"}
        </Button>
      </form>
    </section>
  );
}

function Schedule(props: Shared) {
  const { data, canEdit, refresh, onError, selectedDay, setSelectedDay } =
    props;
  const day = data.days[selectedDay];
  const date = data.week[selectedDay];
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("0");
  const [routineId, setRoutineId] = useState("");
  useEffect(() => {
    if (!day) return;
    setTitle(day.title);
    setMinutes(String(day.minutes));
    setRoutineId(day.routineId ? String(day.routineId) : "");
  }, [day?.id, day?.version]);
  const save = trpc.fitness.savePlanDay.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success(`حُفظ نشاط ${fitnessDays[selectedDay]}`);
    },
    onError,
  });
  const mark = trpc.fitness.setDayDone.useMutation({
    onSuccess: refresh,
    onError,
  });
  if (!day) return null;
  const done = data.doneDates.includes(date);
  const routines = data.routines.filter(
    r => !r.archived || r.id === day.routineId
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">خطتك المرنة</h2>
        <span className="text-xs text-[#77786F]">الأحد — السبت</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {data.days.map((d, i) => {
          const isDone = data.doneDates.includes(data.week[i]);
          return (
            <button
              key={d.id}
              type="button"
              aria-pressed={selectedDay === i}
              onClick={() => setSelectedDay(i)}
              className={`flex min-h-32 flex-col gap-1 rounded-2xl border p-3 text-right ${selectedDay === i ? "border-[#1E3A8A] bg-[#E9EDF7]" : "border-[#E8E5DF] bg-white"}`}
            >
              <span className="text-xs text-[#77786F]">
                {fitnessDays[i]}
                {data.week[i] === data.today ? " · اليوم" : ""}
              </span>
              <strong className="text-sm break-words">{d.title}</strong>
              <span className="text-xs text-[#77786F]">
                {minutesLabel(d.minutes)}
              </span>
              <span
                className={`mt-auto text-xs ${isDone ? "text-[#1E3A8A]" : "text-[#A3A49E]"}`}
              >
                {isDone ? "✓ مكتمل" : "تعديل النشاط"}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-[#77786F]">
        الجدول يتكرر كل أسبوع، والأيام المكتملة محفوظة لكل تاريخ.
      </p>
      <section className={card}>
        <h3 className="font-semibold">
          تعديل نشاط {fitnessDays[selectedDay]}
          <span className="mr-2 text-xs font-normal text-[#77786F]">
            {dateLabel(date, { day: "numeric", month: "long" })}
          </span>
        </h3>
        <form
          className="mt-4 space-y-4"
          onSubmit={e => {
            e.preventDefault();
            save.mutate({
              id: day.id,
              version: day.version,
              title,
              minutes: clampMinutes(minutes),
              routineId: routineId ? Number(routineId) : null,
            });
          }}
        >
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-3">
            <Field label="النشاط">
              <Input
                required
                maxLength={80}
                value={title}
                placeholder="مثل: مشي أو راحة"
                onChange={e => setTitle(e.target.value)}
              />
            </Field>
            <Field label="المدة · دقيقة (0 للراحة)">
              <Input
                type="number"
                min={0}
                max={FITNESS_MAX_MINUTES}
                value={minutes}
                onChange={e => setMinutes(e.target.value)}
              />
            </Field>
            <Field label="جلسة التمرين">
              <select
                className={control}
                value={routineId}
                onChange={e => setRoutineId(e.target.value)}
              >
                <option value="">بدون جلسة</option>
                {routines.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
          </fieldset>
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="submit"
              className="bg-[#1E3A8A]"
              disabled={!canEdit || save.isPending || !title.trim()}
            >
              {save.isPending ? "جارٍ الحفظ…" : "حفظ التعديل"}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[#1E3A8A]"
                checked={done}
                disabled={!canEdit || mark.isPending || date > data.today}
                onChange={e => mark.mutate({ date, done: e.target.checked })}
              />
              أكملت نشاط هذا اليوم
              {date > data.today && (
                <span className="text-xs text-[#77786F]">(يوم قادم)</span>
              )}
            </label>
          </div>
        </form>
      </section>
    </div>
  );
}

function RoutineEditor({
  data,
  routine,
  onClose,
  refresh,
  onError,
  onSaved,
}: {
  data: Overview;
  routine: Routine | "new";
  onClose: () => void;
  refresh: () => Promise<void>;
  onError: (e: { message: string }) => void;
  onSaved: (id: number) => void;
}) {
  const [name, setName] = useState(routine === "new" ? "" : routine.name);
  const [ids, setIds] = useState<number[]>(
    routine === "new" ? [] : routine.exerciseIds
  );
  const save = trpc.fitness.saveRoutine.useMutation({
    onSuccess: async result => {
      await refresh();
      onSaved(result.id);
      toast.success("حُفظت الجلسة");
      onClose();
    },
    onError,
  });
  const available = data.exercises.filter(
    e => !e.archived || ids.includes(e.id)
  );
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle>
            {routine === "new" ? "جلسة جديدة" : "تعديل الجلسة"}
          </DialogTitle>
          <DialogDescription>
            سمِّ الجلسة واختر تمارينها من مكتبتك بالترتيب الذي يناسبك.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            save.mutate({
              ...(routine !== "new"
                ? { id: routine.id, version: routine.version }
                : {}),
              name,
              exerciseIds: ids.filter(id =>
                data.exercises.some(x => x.id === id && !x.archived)
              ),
            });
          }}
        >
          <Field label="اسم الجلسة">
            <Input
              required
              maxLength={80}
              placeholder="مثل: جلسة قوة أ"
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </Field>
          <fieldset className="max-h-64 space-y-2 overflow-y-auto">
            <legend className="mb-2 text-sm">التمارين</legend>
            {available.length ? (
              available.map(e => (
                <label key={e.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#1E3A8A]"
                    checked={ids.includes(e.id)}
                    disabled={!ids.includes(e.id) && ids.length >= 20}
                    onChange={ev =>
                      setIds(
                        ev.target.checked
                          ? [...ids, e.id]
                          : ids.filter(id => id !== e.id)
                      )
                    }
                  />
                  {e.name}
                  {e.category && (
                    <span className="text-xs text-[#77786F]">
                      · {e.category}
                    </span>
                  )}
                </label>
              ))
            ) : (
              <p className="text-sm text-[#77786F]">
                أضف تمارين إلى مكتبتك أولًا.
              </p>
            )}
          </fieldset>
          <Button
            type="submit"
            className="w-full bg-[#1E3A8A]"
            disabled={save.isPending || !name.trim()}
          >
            {save.isPending ? "جارٍ الحفظ…" : "حفظ الجلسة"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Workout(props: Shared) {
  const { data, canEdit, refresh, onError, go, routineId, setRoutineId } =
    props;
  const routines = data.routines.filter(r => !r.archived);
  const routine = routines.find(r => r.id === routineId) ?? routines[0];
  const [editor, setEditor] = useState<Routine | "new" | null>(null);
  const previous = useMemo(() => lastSets(data.logs), [data.logs]);
  const [rows, setRows] = useState<SetRow[]>([]);
  const [minutes, setMinutes] = useState("35");
  const [date, setDate] = useState(data.today);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!routine) return setRows([]);
    setRows(
      routine.exerciseIds.flatMap(id => {
        const e = data.exercises.find(x => x.id === id);
        if (!e) return [];
        const last = previous.get(`id:${id}`);
        return [
          {
            exerciseId: id,
            name: e.name,
            weightKg: last?.weightKg != null ? String(last.weightKg) : "",
            reps: last?.reps != null ? String(last.reps) : "",
            done: false,
          },
        ];
      })
    );
  }, [routine?.id, routine?.version]);
  const save = trpc.fitness.saveLog.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("حُفظت تفاصيل الجلسة في سجلك");
      setNote("");
      go("progress");
    },
    onError,
  });
  const archive = trpc.fitness.archiveRoutine.useMutation({
    onSuccess: async () => {
      await refresh();
      setRoutineId(null);
      toast.success("أُرشفت الجلسة، وبقي سجلها كما هو");
    },
    onError,
  });
  const doneCount = rows.filter(r => r.done).length;
  const update = (i: number, patch: Partial<SetRow>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="الجلسات">
          {routines.map(r => (
            <button
              key={r.id}
              type="button"
              aria-pressed={routine?.id === r.id}
              onClick={() => setRoutineId(r.id)}
              className={`rounded-full border px-4 py-1.5 text-sm ${routine?.id === r.id ? "border-[#1E3A8A] bg-[#1E3A8A] text-white" : "border-[#DEDFDC] bg-white"}`}
            >
              {r.name}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1"
            disabled={!canEdit}
            onClick={() => setEditor("new")}
          >
            <Plus className="size-4" />
            جلسة جديدة
          </Button>
          <Button variant="ghost" size="sm" onClick={() => go("library")}>
            المكتبة
          </Button>
        </div>
      </div>
      {!routine ? (
        <section className={card + " text-center"}>
          <Dumbbell className="mx-auto size-8 text-[#1E3A8A]" />
          <h2 className="mt-3 font-semibold">لا توجد جلسات بعد</h2>
          <p className="mt-2 text-sm text-[#77786F]">
            أنشئ جلسة من تمارين مكتبتك، ثم اربطها بيوم في جدولك.
          </p>
          <Button
            className="mt-4 bg-[#1E3A8A]"
            disabled={!canEdit}
            onClick={() => setEditor("new")}
          >
            أنشئ أول جلسة
          </Button>
        </section>
      ) : (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">{routine.name}</h2>
              <p className="mt-1 text-sm text-[#77786F]">
                سجّل ما نفّذته فعليًا. القيم المبدئية من آخر جلسة سجلتها.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className={chip}>
                مكتمل {doneCount} من {rows.length}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label="تعديل الجلسة"
                disabled={!canEdit}
                onClick={() => setEditor(routine)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="أرشفة الجلسة"
                disabled={!canEdit || archive.isPending}
                onClick={() =>
                  archive.mutate({ id: routine.id, version: routine.version })
                }
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
          <form
            className="mt-5 space-y-4"
            onSubmit={e => {
              e.preventDefault();
              save.mutate({
                date,
                title: routine.name,
                minutes: clampMinutes(minutes),
                note,
                routineId: routine.id,
                sets: rows.map(r => ({
                  exerciseId: r.exerciseId,
                  name: r.name,
                  weightKg: optionalNumber(r.weightKg),
                  reps: optionalNumber(r.reps),
                  done: r.done,
                })),
              });
            }}
          >
            {rows.length ? (
              <div className="space-y-2">
                <div className="hidden grid-cols-[2rem_1fr_5.5rem_5.5rem_2.5rem] gap-2 text-xs text-[#77786F] sm:grid">
                  <span />
                  <span>التمرين</span>
                  <span>كغ</span>
                  <span>تكرار</span>
                  <span>تم</span>
                </div>
                {rows.map((r, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[2rem_1fr_4.5rem_4.5rem_2.5rem] items-center gap-2 border-b border-[#E8E5DF] py-2 last:border-0 sm:grid-cols-[2rem_1fr_5.5rem_5.5rem_2.5rem]"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-[#E9EDF7] text-xs text-[#1E3A8A]">
                      {i + 1}
                    </span>
                    <strong className="text-sm break-words">{r.name}</strong>
                    <Input
                      aria-label={`الوزن بالكيلوغرام · ${r.name}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={500}
                      step="0.25"
                      value={r.weightKg}
                      onChange={e => update(i, { weightKg: e.target.value })}
                    />
                    <Input
                      aria-label={`التكرارات · ${r.name}`}
                      type="number"
                      min={0}
                      max={200}
                      value={r.reps}
                      onChange={e => update(i, { reps: e.target.value })}
                    />
                    <input
                      aria-label={`أكملت ${r.name}`}
                      type="checkbox"
                      className="size-5 accent-[#1E3A8A]"
                      checked={r.done}
                      onChange={e => update(i, { done: e.target.checked })}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#77786F]">
                الجلسة بلا تمارين. عدّلها لاختيار تمارين من مكتبتك.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="مدة الجلسة · دقيقة">
                <Input
                  type="number"
                  min={0}
                  max={FITNESS_MAX_MINUTES}
                  required
                  value={minutes}
                  onChange={e => setMinutes(e.target.value)}
                />
              </Field>
              <Field label="اليوم">
                <Input
                  type="date"
                  max={data.today}
                  required
                  value={date}
                  onChange={e => setDate(e.target.value)}
                />
              </Field>
            </div>
            <Field label="ملاحظة اختيارية">
              <Textarea
                rows={2}
                maxLength={500}
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </Field>
            <Button
              type="submit"
              className="gap-2 bg-[#1E3A8A]"
              disabled={!canEdit || save.isPending}
            >
              <Check className="size-4" />
              {save.isPending ? "جارٍ الحفظ…" : "إنهاء وحفظ الجلسة"}
            </Button>
          </form>
        </section>
      )}
      {editor && (
        <RoutineEditor
          data={data}
          routine={editor}
          onClose={() => setEditor(null)}
          refresh={refresh}
          onError={onError}
          onSaved={setRoutineId}
        />
      )}
    </div>
  );
}

function Progress(props: Shared) {
  const { data, canEdit, refresh, onError } = props;
  const summary = fitnessSummary(data.logs, data.doneDates, data.week);
  const [open, setOpen] = useState<number | null>(null);
  const remove = trpc.fitness.removeLog.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("أُزيل النشاط من السجل");
    },
    onError,
  });
  const stats = [
    ["أنشطة هذا الأسبوع", String(summary.sessions)],
    ["دقائق النشاط", String(summary.minutes)],
    ["أيام مكتملة", `${summary.doneDays} من 7`],
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className={card}>
            <span className="text-xs text-[#77786F]">{label}</span>
            <strong className="mt-2 block text-3xl text-[#1E3A8A]">
              {value}
            </strong>
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className={card}>
          <h2 className="font-semibold">سجل الأنشطة</h2>
          {data.logs.length ? (
            data.logs.map((l: Log) => (
              <div
                key={l.id}
                className="border-b border-[#E8E5DF] py-3 last:border-0"
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-right"
                    aria-expanded={open === l.id}
                    onClick={() => setOpen(open === l.id ? null : l.id)}
                  >
                    <strong className="block text-sm break-words">
                      {l.title}
                    </strong>
                    <small className="text-xs text-[#77786F]">
                      {l.date === data.today
                        ? "اليوم"
                        : dateLabel(l.date, {
                            weekday: "long",
                            day: "numeric",
                            month: "short",
                          })}
                      {l.sets.length ? ` · ${l.sets.length} تمارين` : ""}
                    </small>
                  </button>
                  <span className={chip}>{l.minutes} دقيقة</span>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`إزالة ${l.title} من السجل`}
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate({ id: l.id, version: l.version })
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                {open === l.id && (
                  <div className="mt-2 space-y-1 rounded-xl bg-[#F5F2EE] p-3 text-xs">
                    {l.sets.map((s, i) => (
                      <p key={i}>
                        {s.done ? "✓ " : ""}
                        {s.name}
                        {s.weightKg != null ? ` · ${s.weightKg} كغ` : ""}
                        {s.reps != null ? ` · ${s.reps} تكرار` : ""}
                      </p>
                    ))}
                    {l.note && <p className="break-words">{l.note}</p>}
                    {!l.sets.length && !l.note && <p>لا توجد تفاصيل إضافية.</p>}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="py-6 text-sm text-[#77786F]">
              لم تسجّل نشاطًا بعد. ابدأ من صفحة اليوم.
            </p>
          )}
        </section>
        <Checkins {...props} />
      </div>
    </div>
  );
}

const levels = [
  [0, "لا يوجد انزعاج"],
  [2, "خفيف · 2 من 10"],
  [5, "متوسط · 5 من 10"],
  [8, "مرتفع · 8 من 10"],
] as const;

function Checkins({ data, canEdit }: Shared) {
  const utils = trpc.useUtils();
  const list = trpc.fitness.checkins.useQuery();
  const [area, setArea] = useState("");
  const [level, setLevel] = useState("0");
  const [note, setNote] = useState("");
  const done = () => utils.fitness.checkins.invalidate();
  const save = trpc.fitness.saveCheckin.useMutation({
    onSuccess: async () => {
      setArea("");
      setNote("");
      setLevel("0");
      await done();
      toast.success("حُفظت ملاحظتك الخاصة");
    },
    onError: e => toast.error(e.message),
  });
  const remove = trpc.fitness.removeCheckin.useMutation({
    onSuccess: done,
    onError: e => toast.error(e.message),
  });
  return (
    <section className={card}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">شعورك بعد النشاط</h2>
        <span className={chip + " bg-[#F4E9F0] text-[#7A2E5C]"}>
          <LockKeyhole className="size-3" />
          خاص بك
        </span>
      </div>
      <p className="mt-2 text-xs leading-6 text-[#77786F]">
        اختياري. لا يراه أعضاء اللوحة ولا يُرسل للمساعد. هذه ملاحظات للمتابعة
        وليست تشخيصًا؛ عند ألم مستمر أو شديد راجع مختصًا.
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={e => {
          e.preventDefault();
          save.mutate({ date: data.today, area, level: Number(level), note });
        }}
      >
        <fieldset disabled={!canEdit} className="space-y-3">
          <Field label="المنطقة">
            <Input
              maxLength={60}
              placeholder="مثل: الكتف أو الركبة، أو اتركها فارغة"
              value={area}
              onChange={e => setArea(e.target.value)}
            />
          </Field>
          <Field label="درجة الانزعاج">
            <select
              className={control}
              value={level}
              onChange={e => setLevel(e.target.value)}
            >
              {levels.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="ملاحظة اختيارية">
            <Textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={save.isPending}>
            حفظ الملاحظة
          </Button>
        </fieldset>
      </form>
      <div className="mt-4">
        {list.data?.map(c => (
          <div
            key={c.id}
            className="flex items-start justify-between gap-2 border-t border-[#E8E5DF] py-2 text-sm"
          >
            <div className="min-w-0">
              <p>
                {c.area || "الشعور العام"} · {c.level} من 10
              </p>
              <p className="text-xs text-[#77786F]">
                {dateLabel(c.date, { day: "numeric", month: "short" })}
                {c.note ? " · " : ""}
                <span className="break-words">{c.note}</span>
              </p>
            </div>
            {canEdit && (
              <Button
                variant="ghost"
                size="sm"
                aria-label="حذف الملاحظة نهائيًا"
                disabled={remove.isPending}
                onClick={() => remove.mutate({ id: c.id })}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Library(props: Shared) {
  const { data, canEdit, refresh, onError, routineId } = props;
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [url, setUrl] = useState("");
  const routines = data.routines.filter(r => !r.archived);
  const target = routines.find(r => r.id === routineId) ?? routines[0];
  const saveExercise = trpc.fitness.saveExercise.useMutation({
    onSuccess: async () => {
      setName("");
      setCategory("");
      setUrl("");
      await refresh();
      toast.success("أُضيف التمرين إلى مكتبتك");
    },
    onError,
  });
  const archive = trpc.fitness.archiveExercise.useMutation({
    onSuccess: refresh,
    onError,
  });
  const addToRoutine = trpc.fitness.saveRoutine.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success(`أُضيف التمرين إلى ${target?.name ?? "الجلسة"}`);
    },
    onError,
  });
  const text = search.trim();
  const items = data.exercises.filter(
    e =>
      (showArchived || !e.archived) &&
      (!text || (e.name + " " + e.category).includes(text))
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block flex-1 text-sm">
          ابحث في المكتبة
          <Input
            type="search"
            className="mt-2"
            placeholder="اسم التمرين أو نوعه"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-[#77786F]">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={e => setShowArchived(e.target.checked)}
          />
          إظهار المؤرشفة
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(e => {
          const inTarget = target?.exerciseIds.includes(e.id) ?? false;
          return (
            <article
              key={e.id}
              className={card + (e.archived ? " opacity-60" : "")}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold break-words">{e.name}</h3>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={archive.isPending}
                    onClick={() =>
                      archive.mutate({ id: e.id, archived: !e.archived })
                    }
                  >
                    {e.archived ? "استعادة" : "أرشفة"}
                  </Button>
                )}
              </div>
              <p className="mt-1 text-xs text-[#77786F]">
                {e.category || "بدون تصنيف"}
              </p>
              {e.url && (
                <a
                  href={e.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs text-[#1E3A8A] underline"
                >
                  <ExternalLink className="size-3" />
                  فتح الرابط
                </a>
              )}
              {target && !e.archived && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 w-full gap-1"
                  disabled={!canEdit || inTarget || addToRoutine.isPending}
                  onClick={() =>
                    addToRoutine.mutate({
                      id: target.id,
                      version: target.version,
                      name: target.name,
                      exerciseIds: [
                        ...target.exerciseIds.filter(id =>
                          data.exercises.some(x => x.id === id && !x.archived)
                        ),
                        e.id,
                      ].slice(0, 20),
                    })
                  }
                >
                  {inTarget ? (
                    <Check className="size-4" />
                  ) : (
                    <Plus className="size-4" />
                  )}
                  {inTarget ? `ضمن ${target.name}` : `أضف إلى ${target.name}`}
                </Button>
              )}
            </article>
          );
        })}
        {!items.length && (
          <p className="text-sm text-[#77786F]">لا توجد نتائج.</p>
        )}
      </div>
      <section className={card}>
        <h3 className="font-semibold">أضف تمرينًا أو رابطًا</h3>
        <form
          className="mt-4 space-y-4"
          onSubmit={e => {
            e.preventDefault();
            saveExercise.mutate({
              name,
              category,
              url: url.trim() || null,
            });
          }}
        >
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-3">
            <Field label="الاسم">
              <Input
                required
                maxLength={80}
                placeholder="مثل: جلسة مرونة"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </Field>
            <Field label="النوع">
              <Input
                maxLength={60}
                placeholder="مثل: قوة · جهاز"
                value={category}
                onChange={e => setCategory(e.target.value)}
              />
            </Field>
            <Field label="رابط اختياري">
              <Input
                type="url"
                dir="ltr"
                maxLength={500}
                placeholder="https://"
                value={url}
                onChange={e => setUrl(e.target.value)}
              />
            </Field>
          </fieldset>
          <Button
            type="submit"
            className="bg-[#1E3A8A]"
            disabled={!canEdit || saveExercise.isPending || !name.trim()}
          >
            حفظ في المكتبة
          </Button>
        </form>
      </section>
    </div>
  );
}
