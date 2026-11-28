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
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileDown,
  Loader2,
  Menu,
  Sun,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  MEAL_NOTE_MAX,
  MEAL_TITLE_MAX,
  addDays,
  mealDays,
  mealSlotLabels,
  mealSlots,
  mealWeekday,
  type MealSlot,
} from "@shared/mealPlan";
import { mealPlanPrintHtml } from "@shared/mealPlanPrint";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";

type Overview = inferRouterOutputs<AppRouter>["mealPlan"]["overview"];
type Entry = Overview["entries"][number];
type Page = "today" | "week";
type Props = {
  user: { id: number; name?: string | null };
  board: { id: number; name: string; membershipRole: string };
  boards: Array<{ id: number; name: string }>;
  switchingBoard: boolean;
  onSelectBoard: (id: number) => void;
};
type Editing = { date: string; slot: MealSlot } | null;

const accent = "#8A4B14";
const control =
  "w-full rounded-lg border border-[#DEDFDC] bg-white px-3 py-2 text-sm";
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ar-SA", { calendar: "gregory", ...options }).format(
    new Date(date + "T12:00:00")
  );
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
    title: "أكل اليوم",
    subtitle: "وجبات اليوم في مكان واحد. اختر خانة لتعديلها.",
  },
  {
    key: "week",
    label: "الأسبوع",
    icon: CalendarDays,
    title: "جدول الأسبوع",
    subtitle: "خطط وجبات الأسبوع كاملًا، وصدّره PDF للطباعة أو المشاركة.",
  },
];

function openPrint(html: string) {
  const win = window.open("", "_blank", "width=1100,height=800");
  if (!win) {
    toast.error("اسمح بالنوافذ المنبثقة لإكمال التصدير");
    return;
  }
  win.opener = null;
  win.document.write(html);
  win.document.close();
  win.focus();
  toast.message("اختر «حفظ كملف PDF» من نافذة الطباعة");
  const print = () => win.setTimeout(() => win.print(), 200);
  if (win.document.fonts?.ready) void win.document.fonts.ready.then(print);
  else print();
}

export default function MealPlanBoard({
  user,
  board,
  boards,
  switchingBoard,
  onSelectBoard,
}: Props) {
  const utils = trpc.useUtils();
  const [anchor, setAnchor] = useState<string | undefined>(undefined);
  const query = trpc.mealPlan.overview.useQuery(
    anchor ? { date: anchor } : undefined,
    { placeholderData: previous => previous }
  );
  const canEdit = board.membershipRole !== "viewer";
  const [page, setPage] = useState<Page>("today");
  const [mobile, setMobile] = useState(false);
  const [dayIndex, setDayIndex] = useState<number | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const refresh = () => utils.mealPlan.overview.invalidate();
  const onError = (e: { message: string }) => {
    toast.error(e.message);
    void refresh();
  };
  const data = query.data;
  const current = pages.find(p => p.key === page)!;
  const inThisWeek = data ? data.week.includes(data.today) : true;
  const selectedIndex =
    dayIndex ?? (data && inThisWeek ? mealWeekday(data.today) : 0);
  const selectedDate = data?.week[selectedIndex];

  const copy = trpc.mealPlan.copyWeek.useMutation({
    onSuccess: async result => {
      await refresh();
      toast.success(
        result.copied
          ? `نُسخت ${result.copied} وجبة إلى الخانات الفارغة`
          : "لا توجد خانات فارغة يمكن تعبئتها من الأسبوع السابق"
      );
    },
    onError,
  });

  function go(next: Page) {
    setPage(next);
    setMobile(false);
    window.scrollTo({ top: 0 });
  }
  function moveWeek(days: number) {
    if (!data) return;
    setAnchor(addDays(data.week[0], days));
  }
  function exportPdf(mode: "week" | "day") {
    if (!data) return;
    openPrint(
      mealPlanPrintHtml({
        boardName: board.name,
        mode,
        week: data.week,
        date: selectedDate,
        entries: data.entries.map(e => ({ ...e, slot: e.slot as MealSlot })),
        generatedOn: data.today,
      })
    );
  }
  const cell = (date: string, slot: MealSlot) =>
    data?.entries.find(e => e.date === date && e.slot === slot);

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
        <nav aria-label="أقسام جدول الأكل" className="mt-5 space-y-1">
          {pages.map(p => (
            <button
              key={p.key}
              type="button"
              aria-current={page === p.key ? "page" : undefined}
              onClick={() => go(p.key)}
              className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm ${page === p.key ? "bg-[#F6EDE3] text-[#8A4B14]" : "text-[#4E534E] hover:bg-[#F5F2EE]"}`}
            >
              <p.icon className="size-4" aria-hidden="true" />
              {p.label}
            </button>
          ))}
        </nav>
        <a
          href="/boards/new"
          className="mt-4 block px-3 text-sm text-[#8A4B14]"
        >
          ＋ لوحة جديدة
        </a>
        <BoardManagementLink />
        <div className="mt-10 border-t pt-4 text-sm">{user.name}</div>
      </aside>
      <main className="mx-auto w-full max-w-6xl p-5 sm:p-8">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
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
            حسابك مشاهد في هذه اللوحة، فالتعديل غير متاح، ويمكنك تصدير الجدول.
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
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E5DF] bg-white p-3">
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="الأسبوع السابق"
                  onClick={() => moveWeek(-7)}
                >
                  <ChevronRight className="size-4" />
                </Button>
                <span className="min-w-40 text-center text-sm font-semibold">
                  {dateLabel(data.week[0], { day: "numeric", month: "long" })}
                  {" — "}
                  {dateLabel(data.week[6], { day: "numeric", month: "long" })}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="الأسبوع التالي"
                  onClick={() => moveWeek(7)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                {!inThisWeek && (
                  <Button
                    variant="link"
                    className="text-[#8A4B14]"
                    onClick={() => {
                      setAnchor(undefined);
                      setDayIndex(null);
                    }}
                  >
                    هذا الأسبوع
                  </Button>
                )}
                {query.isFetching && (
                  <Loader2 className="size-4 animate-spin text-[#77786F]" />
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {canEdit && (
                  <Button
                    variant="outline"
                    disabled={copy.isPending}
                    onClick={() =>
                      copy.mutate({
                        from: addDays(data.week[0], -7),
                        to: data.week[0],
                      })
                    }
                  >
                    <Copy className="size-4" />
                    {copy.isPending ? "جارٍ النسخ…" : "نسخ الأسبوع السابق"}
                  </Button>
                )}
                <Button
                  style={{ backgroundColor: accent }}
                  onClick={() => exportPdf(page === "week" ? "week" : "day")}
                >
                  <FileDown className="size-4" />
                  {page === "week" ? "تصدير الأسبوع PDF" : "تصدير اليوم PDF"}
                </Button>
              </div>
            </div>
            {page === "week" ? (
              <WeekGrid
                data={data}
                cell={cell}
                canEdit={canEdit}
                onEdit={setEditing}
              />
            ) : (
              <TodayView
                data={data}
                selectedIndex={selectedIndex}
                onSelectDay={setDayIndex}
                cell={cell}
                canEdit={canEdit}
                onEdit={setEditing}
              />
            )}
            <CellEditor
              key={editing ? `${editing.date}|${editing.slot}` : "none"}
              editing={editing}
              entry={editing ? cell(editing.date, editing.slot) : undefined}
              recentTitles={data.recentTitles}
              onClose={() => setEditing(null)}
              refresh={refresh}
              onError={onError}
            />
          </>
        )}
        <footer className="mt-10 flex flex-wrap justify-between gap-2 border-t border-[#E8E5DF] pt-4 text-xs text-[#77786F]">
          <span>جدول الأكل · قالب داخل وجهة</span>
          <span>جدول للتنظيم، وليس خطة غذائية أو بديلًا عن رأي مختص.</span>
        </footer>
      </main>
    </div>
  );
}

type CellLookup = (date: string, slot: MealSlot) => Entry | undefined;

function MealButton({
  entry,
  slot,
  canEdit,
  onClick,
  large,
}: {
  entry: Entry | undefined;
  slot: MealSlot;
  canEdit: boolean;
  onClick: () => void;
  large?: boolean;
}) {
  const filled = Boolean(entry?.title || entry?.note);
  return (
    <button
      type="button"
      disabled={!canEdit}
      onClick={onClick}
      aria-label={`${mealSlotLabels[slot]}: ${entry?.title || "فارغة"}`}
      className={`flex h-full w-full flex-col items-start gap-1 rounded-xl border p-3 text-right transition-colors enabled:hover:border-[#8A4B14] disabled:cursor-default ${filled ? "border-[#E8E5DF] bg-white" : "border-dashed border-[#DCD6CC] bg-[#FBF9F6]"} ${large ? "min-h-28" : "min-h-20"}`}
    >
      {large && (
        <span className="text-xs font-semibold text-[#8A4B14]">
          {mealSlotLabels[slot]}
        </span>
      )}
      {filled ? (
        <>
          <strong
            className={`break-words font-semibold ${large ? "text-base" : "text-sm"}`}
          >
            {entry!.title || "—"}
          </strong>
          {entry!.note && (
            <span className="text-xs break-words whitespace-pre-line text-[#77786F]">
              {entry!.note}
            </span>
          )}
        </>
      ) : (
        <span className="text-xs text-[#A3A49E]">
          {canEdit ? "＋ أضف" : "—"}
        </span>
      )}
    </button>
  );
}

function TodayView({
  data,
  selectedIndex,
  onSelectDay,
  cell,
  canEdit,
  onEdit,
}: {
  data: Overview;
  selectedIndex: number;
  onSelectDay: (i: number) => void;
  cell: CellLookup;
  canEdit: boolean;
  onEdit: (e: Editing) => void;
}) {
  const date = data.week[selectedIndex];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedIndex, data.week[0]]);
  return (
    <div className="space-y-5">
      <div
        ref={strip}
        role="tablist"
        aria-label="أيام الأسبوع"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {data.week.map((d, i) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={i === selectedIndex}
            onClick={() => onSelectDay(i)}
            className={`flex min-w-16 flex-col items-center rounded-xl border px-3 py-2 text-xs ${i === selectedIndex ? "border-[#8A4B14] bg-[#F6EDE3] text-[#8A4B14]" : "border-[#E8E5DF] bg-white"}`}
          >
            <span>{mealDays[i]}</span>
            <strong className="text-sm">
              {dateLabel(d, { day: "numeric" })}
            </strong>
            {d === data.today && <span className="text-[10px]">اليوم</span>}
          </button>
        ))}
      </div>
      <h2 className="flex items-center gap-2 font-semibold">
        <UtensilsCrossed className="size-4 text-[#8A4B14]" aria-hidden="true" />
        {dateLabel(date, { weekday: "long", day: "numeric", month: "long" })}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {mealSlots.map(slot => (
          <MealButton
            key={slot}
            large
            slot={slot}
            entry={cell(date, slot)}
            canEdit={canEdit}
            onClick={() => onEdit({ date, slot })}
          />
        ))}
      </div>
    </div>
  );
}

function WeekGrid({
  data,
  cell,
  canEdit,
  onEdit,
}: {
  data: Overview;
  cell: CellLookup;
  canEdit: boolean;
  onEdit: (e: Editing) => void;
}) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-2xl border border-[#E8E5DF] bg-white lg:block">
        <table className="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="bg-[#F6EDE3] text-[#8A4B14]">
              <th className="w-28 p-3 text-right">اليوم</th>
              {mealSlots.map(s => (
                <th key={s} className="p-3 text-right">
                  {mealSlotLabels[s]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.week.map((date, i) => (
              <tr
                key={date}
                className={`border-t border-[#EFEBE5] ${date === data.today ? "bg-[#FBF7F2]" : ""}`}
              >
                <th className="p-3 text-right align-top font-semibold">
                  {mealDays[i]}
                  <span className="block text-xs font-normal text-[#77786F]">
                    {dateLabel(date, { day: "numeric", month: "short" })}
                    {date === data.today ? " · اليوم" : ""}
                  </span>
                </th>
                {mealSlots.map(slot => (
                  <td key={slot} className="p-1.5 align-top">
                    <MealButton
                      slot={slot}
                      entry={cell(date, slot)}
                      canEdit={canEdit}
                      onClick={() => onEdit({ date, slot })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-4 lg:hidden">
        {data.week.map((date, i) => (
          <section
            key={date}
            className={`rounded-2xl border bg-white p-4 ${date === data.today ? "border-[#8A4B14]" : "border-[#E8E5DF]"}`}
          >
            <h2 className="mb-3 text-sm font-semibold">
              {mealDays[i]}
              <span className="mr-2 text-xs font-normal text-[#77786F]">
                {dateLabel(date, { day: "numeric", month: "long" })}
                {date === data.today ? " · اليوم" : ""}
              </span>
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {mealSlots.map(slot => (
                <MealButton
                  key={slot}
                  large
                  slot={slot}
                  entry={cell(date, slot)}
                  canEdit={canEdit}
                  onClick={() => onEdit({ date, slot })}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function CellEditor({
  editing,
  entry,
  recentTitles,
  onClose,
  refresh,
  onError,
}: {
  editing: Editing;
  entry: Entry | undefined;
  recentTitles: string[];
  onClose: () => void;
  refresh: () => Promise<void>;
  onError: (e: { message: string }) => void;
}) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const save = trpc.mealPlan.saveEntry.useMutation({
    onSuccess: async (_, input) => {
      await refresh();
      toast.success(
        input.title || input.note ? "حُفظت الوجبة" : "أُفرغت الخانة"
      );
      onClose();
    },
    onError,
  });
  if (!editing) return null;
  const submit = (values: { title: string; note: string }) =>
    save.mutate({
      date: editing.date,
      slot: editing.slot,
      ...values,
      version: entry?.version ?? null,
    });
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent dir="rtl" className="text-right">
        <DialogHeader className="text-right">
          <DialogTitle>
            {mealSlotLabels[editing.slot]} ·{" "}
            {dateLabel(editing.date, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </DialogTitle>
          <DialogDescription>
            اكتب الأكلة، وأضف ملاحظة قصيرة إن احتجت.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            submit({ title: title.trim(), note: note.trim() });
          }}
        >
          <label className="block text-sm">
            الأكلة
            <Input
              autoFocus
              className="mt-2"
              list="meal-plan-recent"
              maxLength={MEAL_TITLE_MAX}
              value={title}
              placeholder="مثل: شوربة عدس وسلطة"
              onChange={e => setTitle(e.target.value)}
            />
            <datalist id="meal-plan-recent">
              {recentTitles.map(t => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </label>
          <label className="block text-sm">
            ملاحظة
            <Textarea
              className="mt-2"
              rows={2}
              maxLength={MEAL_NOTE_MAX}
              value={note}
              placeholder="اختياري: المقادير أو من يجهّزها"
              onChange={e => setNote(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              type="submit"
              style={{ backgroundColor: accent }}
              disabled={save.isPending || (!title.trim() && !note.trim())}
            >
              {save.isPending ? "جارٍ الحفظ…" : "حفظ"}
            </Button>
            {entry && (entry.title || entry.note) && (
              <Button
                type="button"
                variant="ghost"
                className="text-[#7A2E5C]"
                disabled={save.isPending}
                onClick={() => submit({ title: "", note: "" })}
              >
                إفراغ الخانة
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
