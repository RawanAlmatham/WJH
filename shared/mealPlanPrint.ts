import {
  mealDays,
  mealSlotLabels,
  mealSlots,
  mealWeekday,
  type MealCell,
} from "./mealPlan";

export function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ar-SA", {
    calendar: "gregory",
    timeZone: "UTC",
    ...options,
  }).format(new Date(date + "T12:00:00Z"));

const multiline = (value: string) => escapeHtml(value).replaceAll("\n", "<br>");

function cellHtml(cell: MealCell | undefined) {
  if (!cell || (!cell.title && !cell.note))
    return `<span class="empty">—</span>`;
  return `<strong>${escapeHtml(cell.title)}</strong>${
    cell.note ? `<small>${multiline(cell.note)}</small>` : ""
  }`;
}

/**
 * A self-contained, printable RTL page for one day or a whole week. The
 * browser's "Save as PDF" keeps Arabic shaping exact, so no PDF library is
 * needed. Everything user-written is escaped.
 */
export function mealPlanPrintHtml(input: {
  boardName: string;
  mode: "week" | "day";
  week: string[];
  date?: string;
  entries: MealCell[];
  generatedOn: string;
}) {
  const find = (date: string, slot: string) =>
    input.entries.find(e => e.date === date && e.slot === slot);
  const day = input.date ?? input.week[0];
  const range =
    input.mode === "week"
      ? `${dateText(input.week[0], { day: "numeric", month: "long" })} — ${dateText(
          input.week[6],
          { day: "numeric", month: "long", year: "numeric" }
        )}`
      : dateText(day, {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        });
  const body =
    input.mode === "week"
      ? `<table>
          <thead><tr><th class="day">اليوم</th>${mealSlots
            .map(s => `<th>${mealSlotLabels[s]}</th>`)
            .join("")}</tr></thead>
          <tbody>${input.week
            .map(
              date => `<tr>
                <th class="day">${mealDays[mealWeekday(date)]}<span>${escapeHtml(
                  dateText(date, { day: "numeric", month: "short" })
                )}</span></th>
                ${mealSlots.map(s => `<td>${cellHtml(find(date, s))}</td>`).join("")}
              </tr>`
            )
            .join("")}</tbody>
        </table>`
      : `<div class="meals">${mealSlots
          .map(
            s => `<section class="meal">
              <h2>${mealSlotLabels[s]}</h2>
              <div>${cellHtml(find(day, s))}</div>
            </section>`
          )
          .join("")}</div>`;
  const title =
    input.mode === "week" ? "جدول الأكل الأسبوعي" : "جدول الأكل اليومي";
  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} - ${escapeHtml(input.boardName)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      body { margin: 0; background: #F5F2EE; color: #1F2328; font-family: "IBM Plex Sans Arabic", Tahoma, Arial, sans-serif; line-height: 1.6; }
      .toolbar { position: sticky; top: 0; display: flex; align-items: center; justify-content: center; gap: 14px; padding: 12px; background: #1F2328; color: white; }
      .toolbar button { border: 0; border-radius: 8px; padding: 9px 20px; background: white; color: #1F2328; font: inherit; font-weight: 700; cursor: pointer; }
      .sheet { width: min(${input.mode === "week" ? "297mm" : "210mm"}, calc(100% - 24px)); margin: 20px auto; background: white; padding: 12mm; box-shadow: 0 14px 42px rgba(34,39,58,.12); }
      header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 10px; margin-bottom: 14px; border-bottom: 3px solid #8A4B14; }
      .brand { color: #8A4B14; font-size: 12px; font-weight: 700; }
      h1 { margin: 4px 0 0; font-size: 24px; }
      .range { color: #62635F; font-size: 13px; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th, td { border: 1px solid #E4DCD2; padding: 8px 10px; vertical-align: top; text-align: right; font-size: 12px; }
      thead th { background: #F6EDE3; color: #8A4B14; font-size: 13px; }
      th.day { width: 15%; background: #FBF7F2; }
      th.day span { display: block; color: #77786F; font-weight: 400; font-size: 11px; }
      td strong, .meal strong { display: block; font-weight: 600; }
      td small, .meal small { display: block; margin-top: 3px; color: #62635F; font-size: 10.5px; }
      .empty { color: #B9B4AC; }
      tr { break-inside: avoid; page-break-inside: avoid; }
      .meals { display: grid; gap: 12px; }
      .meal { border: 1px solid #E4DCD2; border-radius: 12px; padding: 14px 16px; break-inside: avoid; }
      .meal h2 { margin: 0 0 6px; color: #8A4B14; font-size: 14px; }
      .meal strong { font-size: 17px; }
      .meal small { font-size: 12px; }
      footer { margin-top: 14px; color: #8492a1; font-size: 10px; text-align: center; }
      @page { size: A4 ${input.mode === "week" ? "landscape" : "portrait"}; margin: 10mm; }
      @media print {
        body { background: white; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .toolbar { display: none; }
        .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
      }
    </style>
  </head>
  <body>
    <div class="toolbar"><span>الجدول جاهز</span><button onclick="window.print()">حفظ بصيغة PDF</button></div>
    <main class="sheet">
      <header>
        <div>
          <div class="brand">وجهة · ${escapeHtml(input.boardName)}</div>
          <h1>${title}</h1>
        </div>
        <div class="range">${escapeHtml(range)}</div>
      </header>
      ${body}
      <footer>صدر من وجهة بتاريخ ${escapeHtml(
        dateText(input.generatedOn, {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      )}</footer>
    </main>
  </body>
</html>`;
}
