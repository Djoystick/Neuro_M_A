// Детерминированная чистка выдачи сотрудников (0.8.6): то, что нельзя оставлять на совесть модели.
// Обрывки «—.», доли и проценты без источника, адреса страниц, которых нет в материалах.
import { domainToUnicode } from "node:url";

const MARK = "[подтвердить у клиента]";

/** Модель иногда отдаёт результат JSON-обёрткой {"text": "..."} — снимаем её кодом, а не показываем клиенту. */
export function unwrapModelJson(text: string): string {
  const t = text.trim();
  if (!t.startsWith("{")) return text;
  try {
    const obj = JSON.parse(t) as Record<string, unknown>;
    if (typeof obj.text === "string" && obj.text.trim().length > 100) return obj.text;
  } catch { /* не JSON — отдаём как есть */ }
  return text;
}

/** «Цифры —.», «Срок выезда —.», «Недостающее —:» → честная пометка вместо висячего тире. */
export function cleanDangling(text: string): string {
  return text
    .replace(/[ \t]*—[ \t]*\./g, ` — ${MARK}.`)
    .replace(/[ \t]*—[ \t]*:/g, ` — ${MARK}:`)
    .replace(/:\s*\./g, ".");
}

const STAT_RE = /в\s+половин[еуы]|в\s+большинств[еа]|в\s+\d+\s*(?:%|процент)|\d+\s*(?:%|процент\S*)\s+(?:случаев|выездов|клиентов|поломок|обращений)/i;

/** Доли и проценты о работе клиента без источника («в половине выездов», «в 80% случаев») — с пометкой. */
export function markUnsourcedStats(text: string, source: string): string {
  const src = source.toLowerCase();
  return text.split("\n").map((line) => {
    const m = line.match(STAT_RE);
    if (!m || /\[подтвердить/i.test(line) || src.includes(m[0].toLowerCase())) return line;
    // В строке таблицы пометка ставится ВНУТРЬ последней ячейки, иначе закрывающий «|» теряется
    // и строка выпадает из таблицы (бот показывал 3 карточки из 6).
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) return line.replace(/\|\s*$/, ` ${MARK} |`);
    return `${line.trimEnd()} ${MARK}`;
  }).join("\n");
}

/** Строка кейса в таблице контент-плана без пометки получает [подтвердить: нужен реальный кейс] в ячейку темы. */
export function markCaseRows(text: string): string {
  return text.split("\n").map((line) => {
    const t = line.trim();
    if (!t.startsWith("|") || /\[подтвердить/i.test(t)) return line;
    const cells = line.split("|");
    if (cells.length < 6 || !/кейс/i.test(cells[3] ?? "")) return line;
    cells[4] = ` ${(cells[4] ?? "").trim()} [подтвердить: нужен реальный кейс] `;
    return cells.join("|");
  }).join("\n");
}

/** URL с путём, которого нет в материалах, сводится к сайту из досье; ссылка на неопубликованную статью — к плейсхолдеру; чужой домен — с пометкой. */
export function stripInventedUrls(text: string, source: string): string {
  return text.replace(/https?:\/\/[^\s)\]|"'<>«»]+/gi, (url, offset, full) => {
    const clean = url.replace(/[.,;:!?]+$/, "");
    const tail = url.slice(clean.length);
    const origin = clean.match(/^https?:\/\/[^/]+/i)?.[0] ?? clean;
    const before = String(full).slice(Math.max(0, Number(offset) - 60), Number(offset)).toLowerCase();
    const articleLink = /стать|читайте|читать|подробн/.test(before);
    if (articleLink && (clean === origin || clean === `${origin}/`)) return `[ссылка на статью после публикации]${tail}`;
    if (source.includes(clean)) return url;
    if (origin !== clean && source.includes(origin)) {
      if (articleLink) return `[ссылка на статью после публикации]${tail}`;
      return origin + tail;
    }
    return `${clean} ${MARK}${tail}`;
  });
}

/** Строка таблицы без закрывающего «|» выпадает из таблицы: дописываем разделитель. */
export function balanceTableRows(text: string): string {
  return text.split("\n").map((line) => {
    const t = line.trim();
    if (!t.startsWith("|") || t.endsWith("|")) return line;
    return t.split("|").length >= 3 ? `${line.trimEnd()} |` : line;
  }).join("\n");
}

/** Пустая строка внутри markdown-таблицы рвёт её на куски: бот показывал одну карточку из пяти. */
export function collapseTableBlankLines(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prevRow = out.length > 0 && out[out.length - 1].trim().startsWith("|");
    const nextRow = (lines[i + 1] ?? "").trim().startsWith("|");
    // Пустая строка МЕЖДУ строками таблицы — рвёт её; перед таблицей и после неё — законный отступ.
    if (line.trim() === "" && prevRow && nextRow) continue;
    out.push(line);
  }
  return out.join("\n");
}

const CYR_TO_LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/**
 * Кириллический домен клиента модель транслитерирует («čekgorit.rf», «chekgorit.ru»).
 * Заменяем любые написания транслита на домен из досье. Своё не трогаем.
 */
export function fixSiteMentions(text: string, site?: string | null): string {
  if (!site) return text;
  let host: string;
  try {
    // URL отдаёт IDN в punycode — для транслита нужен юникодный домен.
    host = domainToUnicode(new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname);
  } catch {
    return text;
  }
  const translit = [...host].map((ch) => CYR_TO_LAT[ch] ?? ch).join("");
  if (!translit || translit === host) return text;
  // Модель иногда ставит диакритику на латиницу («čekgorit») — допускаем варианты c/s/z.
  const base = translit.replace(/\.[^.]+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // «ch» в транслите = одна буква «ч», поэтому допускаем и «čekgorit», и «chekgorit».
  const stem = (() => {
    let out = "";
    for (let i = 0; i < base.length; i++) {
      const two = base.slice(i, i + 2);
      if (two === "ch") { out += "[cčć]h?"; i++; }
      else if (two === "sh") { out += "[sš]h?"; i++; }
      else if (two === "zh") { out += "[zž]h?"; i++; }
      else out += base[i] === "c" ? "[cčć]" : base[i] === "s" ? "[sš]" : base[i] === "z" ? "[zž]" : base[i];
    }
    return out;
  })();
  if (!stem) return text;
  const re = new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${stem}\\.[a-z]{2,3}`, "gi");
  return text.replace(re, host);
}

/**
 * Пометки «подтвердить …» — служебные, не текст статьи. Вынимаем их из тела
 * и отдаём списком: в отчёте они идут блоком «Перед публикацией».
 */
export function extractConfirmNotes(text: string): { text: string; notes: string[] } {
  const notes = new Set<string>();
  let body = text.replace(/[ \t]*\[([^\]]*?подтвердить[^\]]*)\][ \t]*/gi, (_m, inner: string) => {
    const note = inner.trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase());
    if (note) notes.add(note);
    return "";
  });
  body = body
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/(^|\n)[ \t]*[.,;:—–][ \t]*(?=\n|$)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: body, notes: [...notes] };
}

const PLATFORM_RE = /(Яндекс\.?(?:Услуг\w*|Карт\w*)?|Yandex|Google|Гугл|Авито|Avito|2ГИС|2gis|Профи\.ру|Profi\.ru|Юла|Youla)/i;
const CLAIM_RE = /выдач|конкурент|агрегат|сниппет|рейтинг|карточк|лидир|обгон|проигрыв/i;

/**
 * «Конкуренты на Яндекс.Услугах» без подтверждения в материалах — не факт.
 * Помечаем строку, но не рвём таблицу: пометка ставится внутрь последней ячейки.
 */
export function markUnverifiedPlatforms(text: string, source: string): string {
  const src = source.toLowerCase();
  return text.split("\n").map((line) => {
    if (/\[подтвердить/i.test(line)) return line;
    const m = line.match(PLATFORM_RE);
    if (!m || !CLAIM_RE.test(line)) return line;
    const token = m[0].toLowerCase().replace(/\./g, "");
    if (src.includes(m[0].toLowerCase()) || src.includes(token)) return line;
    const t = line.trimEnd();
    if (t.trim().startsWith("|") && t.trim().endsWith("|")) return t.replace(/\|\s*$/, " [подтвердить источник] |");
    return `${t} [подтвердить источник]`;
  }).join("\n");
}
