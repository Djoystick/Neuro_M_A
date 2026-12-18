import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";

import { parseDocumentJson } from "@/lib/rust-core";

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export type DocumentFormat = "html" | "docx" | "xlsx";

export type HeadingBlock = {
  id: string;
  kind: "heading";
  level: number;
  text: string;
};

export type ParagraphBlock = {
  id: string;
  kind: "paragraph";
  text: string;
};

export type ListBlock = {
  id: string;
  kind: "list";
  ordered: boolean;
  items: string[];
};

export type TableBlock = {
  id: string;
  kind: "table";
  rows: string[][];
};

export type SheetBlock = {
  id: string;
  kind: "sheet";
  name: string;
  rows: string[][];
};

export type DocumentBlock =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | TableBlock
  | SheetBlock;

export type DocumentMetadata = {
  title?: string | null;
  author?: string | null;
  createdAt?: string | null;
  sheets: string[];
};

export type DocumentStats = {
  blocks: number;
  chars: number;
  headings: number;
  paragraphs: number;
  lists: number;
  tables: number;
  sheets: number;
};

export type NormalizedDocument = {
  version: number;
  fileName: string;
  format: DocumentFormat;
  sizeBytes: number;
  sha256: string;
  title: string;
  metadata: DocumentMetadata;
  blocks: DocumentBlock[];
  warnings: string[];
  truncated: boolean;
  stats: DocumentStats;
};

export type ImportedDocumentSummary = {
  id: string;
  clientId: string | null;
  projectId: string | null;
  fileName: string;
  format: DocumentFormat;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  title: string;
  status: string;
  createdAt: number;
  updatedAt: number;
};

export type LocalImportedDocument = ImportedDocumentSummary & {
  document: NormalizedDocument;
  excludedBlockIds: string[];
};

export class DocumentImportError extends Error {
  code: string;

  constructor(message: string, code = "import_failed") {
    super(message);
    this.name = "DocumentImportError";
    this.code = code;
  }
}

const FORMAT_BY_EXTENSION: Record<string, DocumentFormat> = {
  html: "html",
  htm: "html",
  docx: "docx",
  xlsx: "xlsx",
};

const MIME_BY_FORMAT: Record<DocumentFormat, string> = {
  html: "text/html",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function extensionOf(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  if (dot < 0 || dot === clean.length - 1) return "";
  return clean.slice(dot + 1);
}

export function formatForExtension(fileName: string): DocumentFormat {
  const extension = extensionOf(fileName);
  if (extension === "docm" || extension === "xlsm") {
    throw new DocumentImportError(
      "Файлы с макросами не поддерживаются. Пересохраните документ как DOCX или XLSX.",
      "macro_not_supported",
    );
  }
  if (extension === "doc" || extension === "xls") {
    throw new DocumentImportError(
      "Старый формат .doc/.xls не поддерживается. Пересохраните файл как DOCX или XLSX.",
      "legacy_format",
    );
  }
  const format = FORMAT_BY_EXTENSION[extension];
  if (!format) {
    throw new DocumentImportError(
      "Поддерживаются HTML, DOCX и XLSX. Выберите файл с одним из этих расширений.",
      "unsupported_format",
    );
  }
  return format;
}

/**
 * Cheap client-side gate before handing bytes to the Rust parser.
 * The native parser repeats every check; this only gives instant feedback.
 */
export function validateImportCandidate(
  fileName: string,
  bytes: Uint8Array,
): DocumentFormat {
  const format = formatForExtension(fileName);
  if (bytes.byteLength === 0) {
    throw new DocumentImportError("Файл пустой.", "empty_file");
  }
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new DocumentImportError(
      "Файл больше 20 МБ. Разделите его или уменьшите перед импортом.",
      "file_too_large",
    );
  }
  if (format === "docx" || format === "xlsx") {
    const isZip =
      bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    if (!isZip) {
      throw new DocumentImportError(
        "Файл повреждён или не похож на DOCX/XLSX.",
        "invalid_document",
      );
    }
  } else {
    const head = bytes.subarray(0, Math.min(bytes.byteLength, 8192));
    let binaryControls = 0;
    for (const byte of head) {
      if (byte === 0) {
        binaryControls += 1;
        break;
      }
    }
    if (binaryControls > 0) {
      throw new DocumentImportError(
        "HTML-файл содержит двоичные данные. Проверьте кодировку файла.",
        "invalid_document",
      );
    }
  }
  return format;
}

export function parseRustResponse(raw: string): NormalizedDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DocumentImportError(
      "Не удалось разобрать ответ парсера.",
      "internal",
    );
  }
  if (!parsed || typeof parsed !== "object") {
    throw new DocumentImportError("Пустой ответ парсера.", "internal");
  }
  const response = parsed as {
    ok?: boolean;
    document?: unknown;
    error?: { code?: string; message?: string };
  };
  if (!response.ok || !response.document) {
    throw new DocumentImportError(
      response.error?.message ?? "Не удалось прочитать документ.",
      response.error?.code ?? "invalid_document",
    );
  }
  const document = response.document as NormalizedDocument;
  if (
    typeof document !== "object" ||
    typeof document.fileName !== "string" ||
    !Array.isArray(document.blocks)
  ) {
    throw new DocumentImportError("Неожиданный формат документа.", "internal");
  }
  return document;
}

export async function parseDocumentBytes(
  fileName: string,
  bytes: Uint8Array,
): Promise<NormalizedDocument> {
  validateImportCandidate(fileName, bytes);
  const raw = await parseDocumentJson(fileName, bytes);
  return parseRustResponse(raw);
}

export type PickedDocument = {
  fileName: string;
  mimeType: string;
  document: NormalizedDocument;
};

export async function pickAndParseDocument(): Promise<PickedDocument | null> {
  if (Platform.OS === "web") {
    throw new DocumentImportError(
      "Импорт документов работает в приложении на Android. Веб-версия — только предпросмотр интерфейса.",
      "native_only",
    );
  }
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  const fileName = asset.name || "document";
  const format = formatForExtension(fileName);
  if (typeof asset.size === "number" && asset.size > MAX_IMPORT_BYTES) {
    throw new DocumentImportError(
      "Файл больше 20 МБ. Разделите его или уменьшите перед импортом.",
      "file_too_large",
    );
  }
  const bytes = await new File(asset.uri).bytes();
  const document = await parseDocumentBytes(fileName, bytes);
  return {
    fileName,
    mimeType: asset.mimeType || MIME_BY_FORMAT[format],
    document,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function formatLabel(format: DocumentFormat): string {
  if (format === "docx") return "Word";
  if (format === "xlsx") return "Excel";
  return "HTML";
}

export function blockKindLabel(block: DocumentBlock): string {
  switch (block.kind) {
    case "heading":
      return "Заголовок";
    case "paragraph":
      return "Абзац";
    case "list":
      return "Список";
    case "table":
      return "Таблица";
    case "sheet":
      return `Лист · ${block.name}`;
  }
}

export function blockPlainText(block: DocumentBlock): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return block.text;
    case "list":
      return block.items.join("\n");
    case "table":
    case "sheet":
      return block.rows.map((row) => row.join(" · ")).join("\n");
  }
}

export function visibleBlocks(
  document: NormalizedDocument,
  excludedBlockIds: string[],
): DocumentBlock[] {
  if (excludedBlockIds.length === 0) return document.blocks;
  const excluded = new Set(excludedBlockIds);
  return document.blocks.filter((block) => !excluded.has(block.id));
}

export function documentErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Не удалось импортировать документ";
}
