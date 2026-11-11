import { cn } from "@/lib/utils";

type Timestamp = Date | string | null | undefined;

function timestampText(value: Timestamp) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    calendar: "gregory",
    timeZone: "Asia/Riyadh",
  }).format(new Date(value));
}

export default function TaskTimestamps({
  createdAt,
  updatedAt,
  className,
}: {
  createdAt: Timestamp;
  updatedAt: Timestamp;
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-3 sm:grid-cols-2", className)}>
      <div className="rounded-lg bg-slate-100 px-4 py-3">
        <dt className="text-[11px] text-slate-500">تاريخ إضافة المهمة</dt>
        <dd className="mt-1 text-sm font-medium text-slate-700">
          {timestampText(createdAt)}
        </dd>
      </div>
      <div className="rounded-lg bg-slate-100 px-4 py-3">
        <dt className="text-[11px] text-slate-500">تاريخ آخر تحديث</dt>
        <dd className="mt-1 text-sm font-medium text-slate-700">
          {timestampText(updatedAt)}
        </dd>
      </div>
    </dl>
  );
}
