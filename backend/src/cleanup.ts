// Детерминированная чистка выдачи сотрудников (0.8.6): то, что нельзя оставлять на совесть модели.
// Обрывки «—.», доли и проценты без источника, адреса страниц, которых нет в материалах.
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
