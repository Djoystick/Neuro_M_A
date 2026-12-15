// Бриф в отчёте: ТЗ — это документ, а не полотно текста.
// Модель пишет «### 1. …» … «### 6. …»; здесь разделы режутся на карточки,
// из «Структуры» достаётся дерево H1–H3, из «Заголовков» — варианты с длиной.
// Чистые функции: их проверяют тесты, бота и HTML они не трогают.

export interface BriefBlock {
  num: number;
  label: string;
  markdown: string;
}

export interface OutlineItem {
  level: 1 | 2 | 3;
  text: string;
}

export interface TitleVariant {
  text: string;
  chars: number;
}

const LABELS: Record<number, string> = {
  1: "Цель и аудитория",
  2: "Структура",
  3: "Семантика",
  4: "Тон и стиль",
  5: "Варианты заголовков",
  6: "Объём, CTA и чек-лист",
};

// Заголовки разделов гуляют: «### 1. Цель», «**1. Цель**», «1. Цель:», иногда с эмодзи.
const SECTION_RE = /^[\s*_#>•\p{Emoji_Presentation}]*(\d)[.)]\s*(.*)$/u;
const MAX_HEADING_LEN = 120;

export function parseBriefSections(md: string): BriefBlock[] {
  const lines = md.split("\n");
  const out: BriefBlock[] = [];
  let current: BriefBlock | null = null;
  let lastNum = 0;
  const push = () => {
    if (current && current.markdown.trim()) out.push({ ...current, markdown: current.markdown.trim() });
    current = null;
  };
  for (const line of lines) {
    const hit = line.trim().length <= MAX_HEADING_LEN ? SECTION_RE.exec(line) : null;
    const num = hit ? Number(hit[1]) : 0;
    // Номер раздела только растёт: иначе пункты списка «1. «Заголовок»» внутри
    // раздела 5 открывали бы новый раздел 1 и съедали варианты заголовков.
    if (hit && num >= 1 && num <= 6 && num > lastNum) {
      push();
      lastNum = num;
      // Хвост заголовка — это название раздела, а не первая строка содержимого:
      // длинный хвост оставляем (в нём бывает суть), короткий отбрасываем.
      const rest = hit[2].replace(/[\s*_]+$/, "").trim();
      current = { num, label: LABELS[num], markdown: rest.replace(/[*_]/g, "").length > 40 ? rest : "" };
      continue;
    }
    if (current) current.markdown += "\n" + line;
  }
  push();
  const seen = new Set<number>();
  return out.filter((b) => (seen.has(b.num) ? false : (seen.add(b.num), true)));
}

/** Дерево структуры: строки «H1 …», «H2 …», «## …», «- H2: …». */
export function briefOutline(structureMd: string): OutlineItem[] {
  const out: OutlineItem[] = [];
  for (const raw of structureMd.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    // Модель пишет «**H1: …**» и «- **H2: …** — закрывает вопрос…»:
    // заголовок берём из первой жирной вставки, аннотацию после неё отбрасываем.
    const emphasis = /\*\*([^*]+)\*\*/.exec(line);
    const candidate = (emphasis ? emphasis[1] : line).replace(/[*_]/g, "").trim();
    const tagged = /^(?:[-–—•]\s*)?H([1-3])\s*[:.—-]\s*(.+)$/i.exec(candidate);
    if (tagged) {
      out.push({ level: Number(tagged[1]) as 1 | 2 | 3, text: tagged[2].trim() });
      continue;
    }
    const hashed = /^(#{1,3})\s+(.+)$/.exec(line);
    if (hashed) {
      out.push({ level: hashed[1].length as 1 | 2 | 3, text: hashed[2].replace(/[*_]/g, "").trim() });
    }
  }
  return out;
}

/** Варианты Title/Description с длиной: ««…» — 58 знаков» или просто пункт списка. */
export function titleVariants(headingsMd: string): TitleVariant[] {
  const out: TitleVariant[] = [];
  for (const raw of headingsMd.split("\n")) {
    const line = raw.trim();
    if (!line || /^[-–—•]?\s*description\b/i.test(line)) continue;
    const quoted = /«([^»]{8,120})»/.exec(line);
    const text = quoted ? quoted[1] : line.replace(/^(?:[-–—•*]|\d+[.)])\s*/, "").replace(/[*_`]/g, "").split(/\s+[—-]\s+\d+\s*знак/)[0].trim();
    if (text.length < 8 || text.length > 200) continue;
    out.push({ text, chars: text.length });
  }
  return out.slice(0, 10);
}

/** Чек-лист: пункты списка из последнего раздела. */
export function briefChecklist(checklistMd: string): string[] {
  return checklistMd
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^(?:[-–—•]|☐|\[[ x]\])/.test(l))
    .map((l) => l.replace(/^(?:[-–—•]|☐|\[[ x]\])\s*/, "").replace(/^\*\*|\*\*$/g, "").trim())
    .filter((l) => l.length > 3);
}

/** Раздел «Структура» с деревом и раздел «Заголовки» с длинами — как таблицы. */
export function enrichBriefBlocks(blocks: BriefBlock[]): Array<{ label: string; markdown: string }> {
  return blocks.map((b) => {
    if (b.num === 2) {
      const items = briefOutline(b.markdown);
      if (items.length >= 3) {
        const tree = items
          .map((i) => `${i.level === 1 ? "H1" : i.level === 2 ? "  - H2" : "    - H3"} — ${i.text}`)
          .join("\n");
        return { label: b.label, markdown: `${tree}\n\n${b.markdown}` };
      }
    }
    if (b.num === 5) {
      const variants = titleVariants(b.markdown);
      if (variants.length >= 2) {
        const rows = ["| Вариант | Знаков |", "|---|---|", ...variants.map((v) => `| ${v.text} | ${v.chars} |`)];
        return { label: b.label, markdown: `${rows.join("\n")}\n\n${b.markdown}` };
      }
    }
    return { label: b.label, markdown: b.markdown };
  });
}
