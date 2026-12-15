// Готовый текст в отчёте: статья — это документ с оглавлением, а не простыня.
// Блоки по «## H2» режутся на секции, из них собирается оглавление-чипы,
// цена и телефон выносятся в шапку, «Что подтвердить у клиента» — отдельной секцией.
// Чистые функции: тесты проверяют их без бота и HTML.

export interface LandingBlock { label: string; markdown: string }

export interface LandingDoc {
  intro: string;
  blocks: LandingBlock[];
  confirm: string | null;
  toc: string[];
  prices: string[];
  phones: string[];
  words: number;
}

const CONFIRM_RE = /^[\s*_#]*что подтвердить/i;

function clean(line: string): string {
  return line.replace(/^[\s*_#]+/, "").replace(/[\s*_]+$/, "").trim();
}

export function countWords(md: string): number {
  return md.split(/\s+/).filter((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length > 0).length;
}

export function parseLanding(md: string): LandingDoc {
  const lines = md.split("\n");
  const blocks: LandingBlock[] = [];
  const intro: string[] = [];
  let confirmLines: string[] | null = null;
  let current: LandingBlock | null = null;

  const flush = () => {
    if (current && current.markdown.trim()) blocks.push({ ...current, markdown: current.markdown.trim() });
    if (confirmLines) {
      // раздел «Что подтвердить» уходит из блоков в отдельное поле
      const i = blocks.findIndex((b) => CONFIRM_RE.test(b.label));
      if (i >= 0) {
        confirmLines = blocks[i].markdown.split("\n");
        blocks.splice(i, 1);
      }
      current = null;
    }
  };

  for (const line of lines) {
    const heading = /^\s*(#{2,3})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      current = { label: clean(heading[2]).slice(0, 90), markdown: "" };
      continue;
    }
    if (current) current.markdown += (current.markdown ? "\n" : "") + line;
    else intro.push(line);
  }
  flush();

  const confirmIdx = blocks.findIndex((b) => CONFIRM_RE.test(b.label));
  const confirm = confirmIdx >= 0 ? blocks[confirmIdx].markdown : null;
  const body = confirmIdx >= 0 ? blocks.filter((_, i) => i !== confirmIdx) : blocks;
  const allText = [intro.join("\n"), ...body.map((b) => b.markdown)].join("\n");

  return {
    intro: intro.join("\n").trim(),
    blocks: body,
    confirm,
    toc: body.map((b) => b.label),
    prices: [...new Set(allText.match(/\d[\d\s]{0,7}\s?(?:₽|руб\.?|рублей)/gi) ?? [])],
    phones: [...new Set(allText.match(/\+7\s?\(\d{3}\)\s?[\d\s-]{7,}/g) ?? [])],
    words: countWords(allText),
  };
}

/** Секции отчёта: вступление + блоки + что подтвердить. Меньше двух блоков — одна секция. */
export function renderLandingSections(doc: LandingDoc, original: string): Array<{ label: string; markdown: string }> {
  if (doc.blocks.length < 2) return [{ label: "Готовый текст", markdown: original }];
  const out: Array<{ label: string; markdown: string }> = [];
  if (doc.intro) out.push({ label: "Вступление", markdown: doc.intro });
  out.push(...doc.blocks);
  if (doc.confirm) out.push({ label: "Что подтвердить у клиента", markdown: doc.confirm });
  return out;
}
