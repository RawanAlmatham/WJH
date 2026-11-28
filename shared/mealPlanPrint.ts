import {
  mealDays,
  mealDaysEn,
  mealEnglishReady,
  mealSlotLabels,
  mealSlotLabelsEn,
  mealSlots,
  mealWeekday,
  type MealCell,
  type MealPdfLanguage,
  type MealSlot,
} from "./mealPlan";

export function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const dateText = (
  date: string,
  options: Intl.DateTimeFormatOptions,
  english = false
) =>
  new Intl.DateTimeFormat(english ? "en-GB" : "ar-SA", {
    calendar: "gregory",
    timeZone: "UTC",
    ...options,
  }).format(new Date(date + "T12:00:00Z"));

const multiline = (value: string) => escapeHtml(value).replaceAll("\n", "<br>");

/** Only http(s) links are ever written into the page. */
function safeUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** The English of a cell, falling back to the Arabic until it is ready. */
function english(cell: MealCell) {
  const ready = mealEnglishReady({
    title: cell.title,
    note: cell.note,
    translatedFrom: cell.translatedFrom ?? null,
  });
  return {
    ready: ready && Boolean(cell.titleEn || cell.noteEn),
    title: (ready && cell.titleEn) || cell.title,
    note: (ready && cell.noteEn) || (cell.note ? cell.note : ""),
  };
}

function cellHtml(cell: MealCell | undefined, language: MealPdfLanguage) {
  if (!cell || (!cell.title && !cell.note))
    return `<span class="empty">—</span>`;
  const en = english(cell);
  const url = safeUrl(cell.recipeUrl);
  const recipe = url
    ? `<a class="recipe" href="${escapeHtml(url)}">${
        language === "en" ? "Recipe" : "الوصفة"
      }</a>`
    : "";
  if (language === "en")
    return `<strong>${escapeHtml(en.title)}</strong>${
      en.note ? `<small>${multiline(en.note)}</small>` : ""
    }${recipe}`;
  const arabic = `<strong>${escapeHtml(cell.title)}</strong>${
    cell.note ? `<small>${multiline(cell.note)}</small>` : ""
  }`;
  // Until the English is ready, "both" shows the Arabic once, not twice.
  if (language === "ar" || !en.ready) return arabic + recipe;
  return `${arabic}<div class="en" dir="ltr" lang="en"><span>${escapeHtml(
    en.title
  )}</span>${en.note ? `<small>${multiline(en.note)}</small>` : ""}</div>${recipe}`;
}

const slotLabel = (slot: MealSlot, language: MealPdfLanguage) =>
  language === "en"
    ? mealSlotLabelsEn[slot]
    : language === "both"
      ? `${mealSlotLabels[slot]}<span class="sub" dir="ltr">${mealSlotLabelsEn[slot]}</span>`
      : mealSlotLabels[slot];

const dayLabel = (date: string, language: MealPdfLanguage) => {
  const i = mealWeekday(date);
  const short = dateText(
    date,
    { day: "numeric", month: "short" },
    language === "en"
  );
  if (language === "en") return `${mealDaysEn[i]}<span>${short}</span>`;
  if (language === "both")
    return `${mealDays[i]}<span dir="ltr">${mealDaysEn[i]}</span><span>${short}</span>`;
  return `${mealDays[i]}<span>${short}</span>`;
};

function page(input: {
  language: MealPdfLanguage;
  title: string;
  boardName: string;
  range: string;
  landscape: boolean;
  body: string;
  generatedOn: string;
}) {
  const en = input.language === "en";
  return `<!doctype html>
<html lang="${en ? "en" : "ar"}" dir="${en ? "ltr" : "rtl"}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(input.title)} - ${escapeHtml(input.boardName)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      body { margin: 0; background: #F5F2EE; color: #1F2328; font-family: "IBM Plex Sans Arabic", Tahoma, Arial, sans-serif; line-height: 1.55; }
      .toolbar { position: sticky; top: 0; display: flex; align-items: center; justify-content: center; gap: 14px; padding: 12px; background: #1F2328; color: white; }
      .toolbar button { border: 0; border-radius: 8px; padding: 9px 20px; background: white; color: #1F2328; font: inherit; font-weight: 700; cursor: pointer; }
      .sheet { width: min(${input.landscape ? "297mm" : "210mm"}, calc(100% - 24px)); margin: 20px auto; background: white; padding: 12mm; box-shadow: 0 14px 42px rgba(34,39,58,.12); }
      header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 10px; margin-bottom: 14px; border-bottom: 3px solid #8A4B14; }
      .brand { color: #8A4B14; font-size: 12px; font-weight: 700; }
      h1 { margin: 4px 0 0; font-size: 24px; }
      .range { color: #62635F; font-size: 13px; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th, td { border: 1px solid #E4DCD2; padding: 7px 9px; vertical-align: top; text-align: start; font-size: 12px; }
      thead th { background: #F6EDE3; color: #8A4B14; font-size: 13px; }
      th .sub { display: block; font-weight: 400; font-size: 10.5px; }
      th.day { width: 14%; background: #FBF7F2; }
      th.day span { display: block; color: #77786F; font-weight: 400; font-size: 10.5px; }
      td strong, .meal strong { display: block; font-weight: 600; }
      td small, .meal small { display: block; margin-top: 2px; color: #62635F; font-size: 10.5px; }
      .en { margin-top: 4px; padding-top: 3px; border-top: 1px dashed #E4DCD2; text-align: left; color: #3d4d60; font-size: 11px; }
      .recipe { display: inline-block; margin-top: 3px; color: #8A4B14; font-size: 10.5px; }
      .empty { color: #B9B4AC; }
      tr { break-inside: avoid; page-break-inside: avoid; }
      .meals { display: grid; gap: 12px; }
      .meal { border: 1px solid #E4DCD2; border-radius: 12px; padding: 14px 16px; break-inside: avoid; }
      .meal h2 { margin: 0 0 6px; color: #8A4B14; font-size: 14px; }
      .meal h2 .sub { display: inline; margin-inline-start: 8px; font-weight: 400; font-size: 12px; }
      .meal strong { font-size: 17px; }
      .meal small { font-size: 12px; }
      .meal .en { font-size: 13px; }
      .list { columns: 2; column-gap: 24px; padding: 0; margin: 0; list-style: none; }
      .list li { display: flex; gap: 8px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid #EFEBE5; break-inside: avoid; font-size: 13px; }
      .box { flex: none; width: 12px; height: 12px; border: 1.5px solid #8A4B14; border-radius: 3px; transform: translateY(2px); }
      .list .qty { margin-inline-start: auto; color: #62635F; font-size: 11.5px; white-space: nowrap; }
      .list .item-en { display: block; color: #3d4d60; font-size: 11px; }
      .list .done { color: #A3A49E; text-decoration: line-through; }
      .hint { color: #77786F; font-size: 11px; margin: 0 0 10px; }
      footer { margin-top: 14px; color: #8492a1; font-size: 10px; text-align: center; }
      @page { size: A4 ${input.landscape ? "landscape" : "portrait"}; margin: 10mm; }
      @media print {
        body { background: white; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .toolbar { display: none; }
        .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
      }
    </style>
  </head>
  <body>
    <div class="toolbar"><span>${en ? "Ready" : "الملف جاهز"}</span><button onclick="window.print()">${en ? "Save as PDF" : "حفظ بصيغة PDF"}</button></div>
    <main class="sheet">
      <header>
        <div>
          <div class="brand">${en ? "Wijha" : "وجهة"} · ${escapeHtml(input.boardName)}</div>
          <h1>${input.title}</h1>
        </div>
        <div class="range">${escapeHtml(input.range)}</div>
      </header>
      ${input.body}
      <footer>${en ? "Exported from Wijha on" : "صدر من وجهة بتاريخ"} ${escapeHtml(
        dateText(
          input.generatedOn,
          { day: "numeric", month: "long", year: "numeric" },
          en
        )
      )}</footer>
    </main>
  </body>
</html>`;
}

const titles = {
  week: {
    ar: "جدول الأكل الأسبوعي",
    en: "Weekly Meal Plan",
    both: `جدول الأكل الأسبوعي <span class="sub" dir="ltr" style="font-size:15px;font-weight:400">Weekly Meal Plan</span>`,
  },
  day: {
    ar: "جدول الأكل اليومي",
    en: "Daily Meal Plan",
    both: `جدول الأكل اليومي <span class="sub" dir="ltr" style="font-size:15px;font-weight:400">Daily Meal Plan</span>`,
  },
  shopping: {
    ar: "قائمة المقاضي",
    en: "Shopping List",
    both: `قائمة المقاضي <span class="sub" dir="ltr" style="font-size:15px;font-weight:400">Shopping List</span>`,
  },
};

function weekRange(week: string[], language: MealPdfLanguage) {
  const en = language === "en";
  return `${dateText(week[0], { day: "numeric", month: "long" }, en)} — ${dateText(
    week[6],
    { day: "numeric", month: "long", year: "numeric" },
    en
  )}`;
}

/**
 * A self-contained, printable page for one day or a whole week, in Arabic,
 * English or both. The browser's "Save as PDF" keeps Arabic shaping exact,
 * so no PDF library is needed. Everything user-written is escaped.
 */
export function mealPlanPrintHtml(input: {
  boardName: string;
  mode: "week" | "day";
  week: string[];
  date?: string;
  entries: MealCell[];
  generatedOn: string;
  language?: MealPdfLanguage;
}) {
  const language = input.language ?? "ar";
  const en = language === "en";
  const find = (date: string, slot: string) =>
    input.entries.find(e => e.date === date && e.slot === slot);
  const day = input.date ?? input.week[0];
  const range =
    input.mode === "week"
      ? weekRange(input.week, language)
      : dateText(
          day,
          { weekday: "long", day: "numeric", month: "long", year: "numeric" },
          en
        );
  const body =
    input.mode === "week"
      ? `<table>
          <thead><tr><th class="day">${en ? "Day" : language === "both" ? `اليوم<span class="sub" dir="ltr">Day</span>` : "اليوم"}</th>${mealSlots
            .map(s => `<th>${slotLabel(s, language)}</th>`)
            .join("")}</tr></thead>
          <tbody>${input.week
            .map(
              date => `<tr>
                <th class="day">${dayLabel(date, language)}</th>
                ${mealSlots.map(s => `<td>${cellHtml(find(date, s), language)}</td>`).join("")}
              </tr>`
            )
            .join("")}</tbody>
        </table>`
      : `<div class="meals">${mealSlots
          .map(
            s => `<section class="meal">
              <h2>${slotLabel(s, language)}</h2>
              <div>${cellHtml(find(day, s), language)}</div>
            </section>`
          )
          .join("")}</div>`;
  return page({
    language,
    title: titles[input.mode][language],
    boardName: input.boardName,
    range,
    landscape: input.mode === "week",
    body,
    generatedOn: input.generatedOn,
  });
}

/** The week's shopping list as a printable checklist. */
export function shoppingPrintHtml(input: {
  boardName: string;
  week: string[];
  items: Array<{
    name: string;
    nameEn: string;
    quantity: string;
    quantityEn?: string;
    checked: boolean;
  }>;
  generatedOn: string;
  language?: MealPdfLanguage;
}) {
  const language = input.language ?? "ar";
  const en = language === "en";
  const items = input.items
    .map(i => {
      const name =
        language === "en"
          ? escapeHtml(i.nameEn || i.name)
          : `${escapeHtml(i.name)}${
              language === "both" && i.nameEn
                ? `<span class="item-en" dir="ltr">${escapeHtml(i.nameEn)}</span>`
                : ""
            }`;
      const quantity = en ? i.quantityEn || i.quantity : i.quantity;
      return `<li><span class="box"></span><span class="${i.checked ? "done" : ""}">${name}</span>${
        quantity ? `<span class="qty">${escapeHtml(quantity)}</span>` : ""
      }</li>`;
    })
    .join("");
  return page({
    language,
    title: titles.shopping[language],
    boardName: input.boardName,
    range: weekRange(input.week, language),
    landscape: false,
    body: `<p class="hint">${
      en ? "Quantities are approximate." : "الكميات تقديرية."
    }</p><ul class="list">${items || `<li>${en ? "The list is empty." : "القائمة فارغة."}</li>`}</ul>`,
    generatedOn: input.generatedOn,
  });
}
