// Детерминированная чистка выдачи сотрудников (0.8.6): то, что нельзя оставлять на совесть модели.
// Обрывки «—.», доли и проценты без источника, адреса страниц, которых нет в материалах.
const MARK = "[подтвердить у клиента]";

/** «Цифры —.», «Срок выезда —.», «Недостающее —:» → честная пометка вместо висячего тире. */
export function cleanDangling(text: string): string {
  return text
    .replace(/[ \t]*—[ \t]*\./g, ` — ${MARK}.`)
    .replace(/[ \t]*—[ \t]*:/g, ` — ${MARK}:`);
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

/** URL с путём, которого нет в материалах, сводится к сайту из досье; чужой домен — с пометкой. */
export function stripInventedUrls(text: string, source: string): string {
  return text.replace(/https?:\/\/[^\s)\]|"'<>«»]+/gi, (url) => {
    const clean = url.replace(/[.,;:!?]+$/, "");
    const tail = url.slice(clean.length);
    if (source.includes(clean)) return url;
    const origin = clean.match(/^https?:\/\/[^/]+/i)?.[0] ?? clean;
    if (origin !== clean && source.includes(origin)) return origin + tail;
    return `${clean} ${MARK}${tail}`;
  });
}
