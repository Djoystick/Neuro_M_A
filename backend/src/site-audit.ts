// Разбор страницы в отчёте: каждый блок аудита — отдельная карточка.
// Модели пишут аудит одним полотном с жирными подзаголовками; на телефоне это стена текста.
// Здесь блоки режутся на секции, чтобы редакционный шаблон показал их карточками.

export interface AuditBlock {
  label: string;
  markdown: string;
}

// Заголовки моделей гуляют: «**Что работает:**», «## Что работает», «**Что теряет трафик/конверсии:**»,
// иногда с эмодзи. Ловим по ключевой фразе в начале строки и не трогаем обычные абзацы.
const LABELS: Array<{ re: RegExp; label: string }> = [
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*интент(?![а-яёa-z])/iu, label: "Интент" },
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*что работает(?![а-яёa-z])/iu, label: "Что работает" },
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*что теря(ет|ют)(?![а-яёa-z])/iu, label: "Что теряет трафик и конверсии" },
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*приоритетные действия(?![а-яёa-z])/iu, label: "Приоритетные действия" },
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*было\s*→\s*стало(?![а-яёa-z])/iu, label: "Было → стало" },
  { re: /^[\s*_#>\-•\p{Emoji_Presentation}]*чек-лист внедрения(?![а-яёa-z])/iu, label: "Чек-лист внедрения" },
];

const MAX_HEADING_LEN = 90;

/** Режет готовый аудит на блоки по жирным подзаголовкам. Пустой список — формат не распознан. */
export function splitAuditSections(summary: string): AuditBlock[] {
  const lines = summary.split("\n");
  const out: AuditBlock[] = [];
  let current: AuditBlock | null = null;
  const push = () => {
    if (current && current.markdown.trim()) out.push({ label: current.label, markdown: current.markdown.trim() });
    current = null;
  };
  for (const line of lines) {
    const headingLike = line.trim().length <= MAX_HEADING_LEN;
    const hit = headingLike ? LABELS.find((l) => l.re.test(line)) : undefined;
    if (hit) {
      push();
      const rest = line
        .replace(hit.re, "")
        .replace(/^[\s*_#>:•—-]+/, "")
        .replace(/[\s*_]+$/, "")
        .trim();
      current = { label: hit.label, markdown: rest };
      continue;
    }
    if (current) current.markdown += "\n" + line;
  }
  push();
  return out;
}
