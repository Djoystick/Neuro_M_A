import type {
  DocumentBlock,
  DocumentFormat,
  NormalizedDocument,
} from "./documents";

export const DOSSIER_FIELDS = [
  "name",
  "business",
  "region",
  "site",
  "contacts",
  "smm_platforms",
  "smm_topics",
  "smm_frequency",
  "tone",
  "notes",
  "competitors",
] as const;

export type DossierField = (typeof DOSSIER_FIELDS)[number];

export type DossierFieldMeta = {
  label: string;
  question: string;
  hint: string;
  limit: number;
  multiline?: boolean;
};

export const DOSSIER_META: Record<DossierField, DossierFieldMeta> = {
  name: {
    label: "Название",
    question: "Как называется клиент или проект?",
    hint: "Короткое рабочее название, которое будет видно в дереве",
    limit: 80,
  },
  business: {
    label: "Чем занимается",
    question: "Чем занимается клиент и какие услуги или товары продаёт?",
    hint: "Сфера, основные направления, чем отличается от других",
    limit: 240,
  },
  region: {
    label: "География",
    question: "Где работает клиент: город, район или регион?",
    hint: "Город, регион или онлайн",
    limit: 120,
  },
  site: {
    label: "Сайт",
    question: "Есть ли у клиента сайт или посадочная страница?",
    hint: "Можно оставить пустым, если сайта нет",
    limit: 200,
  },
  contacts: {
    label: "Контакты",
    question: "Какие контакты используем в публикациях?",
    hint: "Телефон, мессенджер, почта или ссылка на профиль",
    limit: 120,
  },
  smm_platforms: {
    label: "Площадки",
    question: "Где публикуемся или планируем публиковаться?",
    hint: "Например: ВКонтакте, Telegram, сайт",
    limit: 120,
  },
  smm_topics: {
    label: "Рубрики",
    question: "Какие темы и рубрики интересны аудитории?",
    hint: "Через запятую: польза, кейсы, новости, акции",
    limit: 240,
  },
  smm_frequency: {
    label: "Частота постов",
    question: "Как часто нужно публиковать материалы?",
    hint: "Например: 3 раза в неделю",
    limit: 80,
  },
  tone: {
    label: "Тон",
    question: "Каким тоном общаться с аудиторией?",
    hint: "Например: деловой, на «вы», дружелюбный",
    limit: 80,
  },
  notes: {
    label: "Примечания",
    question: "Что ещё важно передать сотрудникам?",
    hint: "Ограничения, договорённости, важные детали",
    limit: 1000,
    multiline: true,
  },
  competitors: {
    label: "Конкуренты",
    question: "Кто основные конкуренты?",
    hint: "Названия или ссылки на группы и сайты",
    limit: 600,
    multiline: true,
  },
};

export type DossierValues = Partial<Record<DossierField, string>>;

export type DossierSource =
  | { kind: "manual" }
  | { kind: "interview"; at: number }
  | { kind: "prefill"; at: number }
  | {
      kind: "document";
      fileName: string;
      sha256: string;
      blocks: string[];
      at: number;
    };

export type DossierAnswer = {
  field: DossierField;
  value: string;
  source: DossierSource;
  updatedAt: number;
};

export type DossierAnswerInput = {
  field: DossierField;
  value: string;
  source: DossierSource;
};

export type DossierExtractBlock =
  | { id: string; kind: "heading"; level: number; text: string }
  | { id: string; kind: "paragraph"; text: string }
  | { id: string; kind: "list"; ordered: boolean; items: string[] }
  | { id: string; kind: "table"; rows: string[][] }
  | { id: string; kind: "sheet"; name: string; rows: string[][] };

export type DossierExtractRequest = {
  file_name: string;
  format: string;
  sha256: string;
  dossier: Record<string, string>;
  blocks: DossierExtractBlock[];
};

export type ExtractedDossierField = {
  field: DossierField;
  value: string;
  sourceBlocks: string[];
  confidence: number;
};

export type ExtractedDossierFieldRaw = {
  field: string;
  value: string;
  source_blocks?: unknown;
  confidence?: unknown;
};

export type DossierDiffItem = {
  field: DossierField;
  label: string;
  current: string;
  proposed: string;
  kind: "new" | "replace";
  confidence: number;
  sourceBlocks: string[];
  selected: boolean;
};

export type ExtractDocumentInput = {
  fileName: string;
  format: string;
  sha256: string;
  document: Pick<NormalizedDocument, "blocks">;
};

export type BuildExtractOptions = {
  maxTotalChars?: number;
  maxBlockChars?: number;
  maxBlocks?: number;
};

export type BuildExtractResult = {
  request: DossierExtractRequest;
  sourceMap: Record<string, string>;
  truncatedLocally: boolean;
};

export type ExtractDocumentPayloadInput = {
  fileName: string;
  format: DocumentFormat | string;
  sha256: string;
  document: Pick<NormalizedDocument, "blocks">;
  excludedBlockIds: string[];
  values: DossierValues;
};

export const MAX_EXTRACT_BLOCKS = 4000;
export const MAX_EXTRACT_TOTAL_CHARS = 60_000;
export const MAX_EXTRACT_BLOCK_CHARS = 14_000;
const MAX_TABLE_ROWS = 1000;
const MAX_TABLE_COLS = 50;
const MAX_LIST_ITEMS = 1000;
const MAX_CELL_CHARS = 2000;
const MAX_SOURCE_BLOCKS = 12;

export function isDossierField(value: unknown): value is DossierField {
  return (
    typeof value === "string" &&
    (DOSSIER_FIELDS as readonly string[]).includes(value)
  );
}

export function normalizeDossierValue(
  field: DossierField,
  raw: unknown,
): string {
  if (typeof raw !== "string") return "";
  const limit = DOSSIER_META[field].limit;
  const cleaned = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
  const compact = DOSSIER_META[field].multiline
    ? cleaned.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n")
    : cleaned.replace(/\s+/g, " ");
  return compact.slice(0, limit).trim();
}

export function valuesFromClient(client: {
  name?: string;
  industry?: string;
  city?: string;
  notes?: string;
}): DossierValues {
  const values: DossierValues = {};
  const seed: Array<[DossierField, string | undefined]> = [
    ["name", client.name],
    ["business", client.industry],
    ["region", client.city],
    ["notes", client.notes],
  ];
  for (const [field, raw] of seed) {
    const value = normalizeDossierValue(field, raw);
    if (value) values[field] = value;
  }
  return values;
}

export function valuesFromDossierAnswers(
  seeded: DossierValues,
  answers: DossierAnswer[],
): DossierValues {
  const values: DossierValues = { ...seeded };
  for (const answer of answers) {
    if (!isDossierField(answer.field)) continue;
    const value = normalizeDossierValue(answer.field, answer.value);
    if (value) values[answer.field] = value;
  }
  return values;
}

export function dossierProgress(values: DossierValues): {
  filled: number;
  total: number;
  missing: DossierField[];
} {
  const missing: DossierField[] = [];
  let filled = 0;
  for (const field of DOSSIER_FIELDS) {
    if (normalizeDossierValue(field, values[field])) filled += 1;
    else missing.push(field);
  }
  return { filled, total: DOSSIER_FIELDS.length, missing };
}

export function interviewAnswer(
  field: DossierField,
  raw: unknown,
  now = Date.now(),
): DossierAnswerInput {
  return {
    field,
    value: normalizeDossierValue(field, raw),
    source: { kind: "interview", at: now },
  };
}

export function encodeDossierSource(source: DossierSource): string {
  return JSON.stringify(source);
}

export function decodeDossierSource(raw: string): DossierSource {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (record.kind === "manual") return { kind: "manual" };
      if (record.kind === "interview") {
        return {
          kind: "interview",
          at:
            typeof record.at === "number" && Number.isFinite(record.at)
              ? record.at
              : 0,
        };
      }
      if (record.kind === "prefill") {
        return {
          kind: "prefill",
          at:
            typeof record.at === "number" && Number.isFinite(record.at)
              ? record.at
              : 0,
        };
      }
      if (record.kind === "document") {
        const blocks = Array.isArray(record.blocks)
          ? record.blocks
              .filter((item): item is string => typeof item === "string")
              .slice(0, MAX_SOURCE_BLOCKS)
          : [];
        return {
          kind: "document",
          fileName:
            typeof record.fileName === "string" && record.fileName.trim()
              ? record.fileName.trim().slice(0, 240)
              : "документ",
          sha256: typeof record.sha256 === "string" ? record.sha256 : "",
          blocks,
          at:
            typeof record.at === "number" && Number.isFinite(record.at)
              ? record.at
              : 0,
        };
      }
    }
  } catch {
    // Старые или повреждённые записи показываем как ручные.
  }
  return { kind: "manual" };
}

export function dossierSourceLabel(source: DossierSource): string {
  if (source.kind === "document") return `Из документа · ${source.fileName}`;
  if (source.kind === "interview") return "Из ответа Тимлида";
  if (source.kind === "prefill") return "Собрано автоматически";
  return "Вручную";
}

export function normalizeExtractedFields(
  rawFields: ExtractedDossierFieldRaw[],
  sourceMap: Record<string, string> = {},
): ExtractedDossierField[] {
  const byField = new Map<DossierField, ExtractedDossierField>();
  for (const raw of rawFields) {
    if (!raw || !isDossierField(raw.field)) continue;
    const value = normalizeDossierValue(raw.field, raw.value);
    if (!value) continue;
    const confidenceRaw =
      typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
        ? raw.confidence
        : 0;
    const confidence = Math.min(1, Math.max(0, confidenceRaw));
    const sourceBlocks: string[] = [];
    if (Array.isArray(raw.source_blocks)) {
      for (const item of raw.source_blocks) {
        if (typeof item !== "string") continue;
        const mapped = sourceMap[item] ?? item;
        if (mapped && !sourceBlocks.includes(mapped)) sourceBlocks.push(mapped);
        if (sourceBlocks.length >= MAX_SOURCE_BLOCKS) break;
      }
    }
    const candidate: ExtractedDossierField = {
      field: raw.field,
      value,
      sourceBlocks,
      confidence,
    };
    const existing = byField.get(raw.field);
    if (!existing || candidate.confidence > existing.confidence) {
      byField.set(raw.field, candidate);
    }
  }
  return DOSSIER_FIELDS.flatMap((field) => {
    const item = byField.get(field);
    return item ? [item] : [];
  });
}

export function buildDossierDiff(
  current: DossierValues,
  extracted: ExtractedDossierField[],
): DossierDiffItem[] {
  const items: DossierDiffItem[] = [];
  for (const item of extracted) {
    const proposed = normalizeDossierValue(item.field, item.value);
    if (!proposed) continue;
    const existing = normalizeDossierValue(item.field, current[item.field]);
    if (existing === proposed) continue;
    const kind: DossierDiffItem["kind"] = existing ? "replace" : "new";
    items.push({
      field: item.field,
      label: DOSSIER_META[item.field].label,
      current: existing,
      proposed,
      kind,
      confidence: item.confidence,
      sourceBlocks: item.sourceBlocks,
      // Новые поля можно принять сразу, перезапись требует явного выбора.
      selected: kind === "new",
    });
  }
  return items;
}

export function selectedDossierAnswers(
  diff: DossierDiffItem[],
  document: { fileName: string; sha256: string },
  now = Date.now(),
): DossierAnswerInput[] {
  return diff
    .filter((item) => item.selected)
    .map((item) => ({
      field: item.field,
      value: normalizeDossierValue(item.field, item.proposed),
      source: {
        kind: "document" as const,
        fileName: document.fileName || "документ",
        sha256: document.sha256,
        blocks: item.sourceBlocks.slice(0, MAX_SOURCE_BLOCKS),
        at: now,
      },
    }))
    .filter((answer) => answer.value.length > 0);
}

function cleanText(raw: string, limit: number): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, limit)
    .trim();
}

function singleLine(raw: string, limit: number): string {
  return cleanText(raw, limit).replace(/\s+/g, " ");
}

type TrimmedBlock = {
  block: DossierExtractBlock;
  chars: number;
  truncated: boolean;
};

function trimTextBlock(
  block: Extract<DocumentBlock, { kind: "heading" | "paragraph" }>,
  id: string,
  budget: number,
): TrimmedBlock | null {
  const raw = cleanText(block.text, budget + 1);
  if (!raw) return null;
  const text = raw.slice(0, Math.max(0, budget)).trim();
  if (!text) return null;
  return {
    block:
      block.kind === "heading"
        ? {
            id,
            kind: "heading",
            level: Math.min(6, Math.max(1, Math.round(block.level || 2))),
            text,
          }
        : { id, kind: "paragraph", text },
    chars: text.length,
    truncated: raw.length > text.length,
  };
}

function trimListBlock(
  block: Extract<DocumentBlock, { kind: "list" }>,
  id: string,
  budget: number,
): TrimmedBlock | null {
  const items: string[] = [];
  let used = 0;
  let truncated = block.items.length > MAX_LIST_ITEMS;
  for (const rawItem of block.items.slice(0, MAX_LIST_ITEMS)) {
    const clean = singleLine(rawItem, MAX_CELL_CHARS);
    if (!clean) continue;
    if (used >= budget) {
      truncated = true;
      break;
    }
    const item = clean.slice(0, budget - used).trim();
    if (item.length < clean.length) truncated = true;
    if (!item) continue;
    items.push(item);
    used += item.length;
  }
  if (items.length === 0) return null;
  return {
    block: { id, kind: "list", ordered: block.ordered === true, items },
    chars: used,
    truncated,
  };
}

function trimRows(
  rawRows: string[][],
  budget: number,
): { rows: string[][]; chars: number; truncated: boolean } {
  const rows: string[][] = [];
  let used = 0;
  let truncated = rawRows.length > MAX_TABLE_ROWS;
  for (const rawRow of rawRows.slice(0, MAX_TABLE_ROWS)) {
    if (used >= budget) {
      truncated = true;
      break;
    }
    const row: string[] = [];
    for (const rawCell of rawRow.slice(0, MAX_TABLE_COLS)) {
      const clean = singleLine(rawCell, MAX_CELL_CHARS);
      if (!clean) {
        row.push("");
        continue;
      }
      if (used >= budget) {
        truncated = true;
        break;
      }
      const cell = clean.slice(0, budget - used).trim();
      if (cell.length < clean.length) truncated = true;
      if (cell) {
        row.push(cell);
        used += cell.length;
      } else {
        row.push("");
      }
    }
    if (row.some((cell) => cell.length > 0)) rows.push(row);
    if (rawRow.length > MAX_TABLE_COLS) truncated = true;
  }
  return { rows, chars: used, truncated };
}

function trimBlock(
  block: DocumentBlock,
  id: string,
  budget: number,
): TrimmedBlock | null {
  if (budget <= 0) return null;
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return trimTextBlock(block, id, budget);
    case "list":
      return trimListBlock(block, id, budget);
    case "table": {
      const trimmed = trimRows(block.rows, budget);
      if (trimmed.rows.length === 0) return null;
      return {
        block: { id, kind: "table", rows: trimmed.rows },
        chars: trimmed.chars,
        truncated: trimmed.truncated,
      };
    }
    case "sheet": {
      const trimmed = trimRows(block.rows, budget);
      if (trimmed.rows.length === 0) return null;
      return {
        block: {
          id,
          kind: "sheet",
          name: singleLine(block.name || "Лист", 160) || "Лист",
          rows: trimmed.rows,
        },
        chars: trimmed.chars,
        truncated: trimmed.truncated,
      };
    }
  }
}

function compactDossier(values: DossierValues): Record<string, string> {
  const result: Record<string, string> = {};
  for (const field of DOSSIER_FIELDS) {
    const value = normalizeDossierValue(field, values[field]);
    if (value) result[field] = value;
  }
  return result;
}

export function buildExtractPayload(
  input: ExtractDocumentInput,
  excludedBlockIds: string[],
  current: DossierValues,
  options: BuildExtractOptions = {},
): BuildExtractResult {
  const maxTotalChars = options.maxTotalChars ?? MAX_EXTRACT_TOTAL_CHARS;
  const maxBlockChars = options.maxBlockChars ?? MAX_EXTRACT_BLOCK_CHARS;
  const maxBlocks = options.maxBlocks ?? MAX_EXTRACT_BLOCKS;
  const excluded = new Set(excludedBlockIds);
  const sourceMap: Record<string, string> = {};
  const blocks: DossierExtractBlock[] = [];
  let used = 0;
  let truncatedLocally = false;
  let ordinal = 0;

  for (const block of input.document.blocks) {
    if (excluded.has(block.id)) continue;
    if (blocks.length >= maxBlocks || used >= maxTotalChars) {
      truncatedLocally = true;
      break;
    }
    ordinal += 1;
    const extractId = `b${ordinal}`;
    const budget = Math.min(maxBlockChars, maxTotalChars - used);
    const trimmed = trimBlock(block, extractId, budget);
    if (!trimmed) continue;
    sourceMap[extractId] = block.id;
    blocks.push(trimmed.block);
    used += trimmed.chars;
    if (trimmed.truncated) truncatedLocally = true;
  }

  return {
    request: {
      file_name: input.fileName.trim().slice(0, 240) || "document",
      format: String(input.format).trim().toLowerCase() || "file",
      sha256: input.sha256.trim().toLowerCase(),
      dossier: compactDossier(current),
      blocks,
    },
    sourceMap,
    truncatedLocally,
  };
}

export function buildExtractPayloadForDocument(
  input: ExtractDocumentPayloadInput,
  options: BuildExtractOptions = {},
): BuildExtractResult {
  return buildExtractPayload(
    {
      fileName: input.fileName,
      format: input.format,
      sha256: input.sha256,
      document: input.document,
    },
    input.excludedBlockIds,
    input.values,
    options,
  );
}
