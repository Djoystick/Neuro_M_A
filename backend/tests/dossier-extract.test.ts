// Проверки импорта документа в досье: валидация NormalizedDoc, сборка промпта,
// строгий разбор JSON и повтор при невалидном ответе модели.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDocumentChunk,
  buildExtractionSystemPrompt,
  buildExtractionUserPrompt,
  extractDossier,
  ExtractionFailedError,
  ExtractionInputError,
  parseExtractRequest,
  parseExtractionResponse,
} from "../src/dossier-extract.ts";

const BLOCKS = [
  { id: "b1", kind: "heading", level: 1, text: "Бриф для агентства" },
  { id: "b2", kind: "paragraph", text: "Клиент: Кофейня «Утро». Город: Казань. Сайт: utro.example." },
  {
    id: "b3",
    kind: "list",
    ordered: false,
    items: ["Telegram", "ВКонтакте", "Тон: спокойный, дружелюбный"],
  },
  {
    id: "b4",
    kind: "table",
    rows: [
      ["Площадка", "Частота"],
      ["Telegram", "3 раза в неделю"],
    ],
  },
];

function expectInputError(fn: () => unknown, code: "invalid_request" | "empty_document"): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof ExtractionInputError);
    assert.equal(err.code, code);
    assert.equal(err.status, 400);
    return true;
  });
}

test("parseExtractRequest: пустой и битый документ отклоняются", () => {
  expectInputError(() => parseExtractRequest({ blocks: [] }), "empty_document");
  expectInputError(() => parseExtractRequest({ blocks: [{ id: "b1", kind: "paragraph", text: "   " }] }), "empty_document");
  expectInputError(() => parseExtractRequest({ blocks: "нет" }), "invalid_request");
  expectInputError(() => parseExtractRequest({ blocks: [{ id: "b1", kind: "image" }] }), "invalid_request");
  expectInputError(
    () =>
      parseExtractRequest({
        blocks: [
          { id: "b1", kind: "paragraph", text: "один" },
          { id: "b1", kind: "paragraph", text: "дубль" },
        ],
      }),
    "invalid_request",
  );
});

test("parseExtractRequest: чистит блоки и обрезает досье до лимитов", () => {
  const req = parseExtractRequest({
    file_name: "  brief.docx  ",
    format: "DOCX",
    sha256: "A".repeat(64),
    dossier: { name: "Старое имя", tone: "т".repeat(500), unknown: "не поле" },
    blocks: [
      { id: "b1", kind: "heading", level: 99, text: " Заголовок\r\n " },
      { id: "b2", kind: "list", items: [" Пункт 1 ", "", 42], ordered: true },
      { id: "b3", kind: "table", rows: [[" A ", 5], ["", ""], ["B", "C"]] },
      { id: "b4", kind: "sheet", name: "  ", rows: [["X"]] },
      { id: "b5", kind: "paragraph", text: "" },
    ],
  });

  assert.equal(req.file_name, "brief.docx");
  assert.equal(req.format, "docx");
  assert.equal(req.sha256, "a".repeat(64));
  assert.equal(req.dossier.name, "Старое имя");
  assert.equal(req.dossier.tone?.length, 80);
  assert.equal("unknown" in req.dossier, false);
  assert.deepEqual(req.blocks, [
    { id: "b1", kind: "heading", level: 6, text: "Заголовок" },
    { id: "b2", kind: "list", ordered: true, items: ["Пункт 1"] },
    { id: "b3", kind: "table", rows: [["A", "5"], ["B", "C"]] },
    { id: "b4", kind: "sheet", name: "Лист", rows: [["X"]] },
  ]);
});

test("buildDocumentChunk: длинный документ обрезается по лимиту и помечается", () => {
  const blocks = [
    { id: "b1", kind: "paragraph" as const, text: "а".repeat(40) },
    { id: "b2", kind: "paragraph" as const, text: "б".repeat(40) },
    { id: "b3", kind: "paragraph" as const, text: "в".repeat(40) },
  ];
  const chunk = buildDocumentChunk(blocks, 110);
  assert.equal(chunk.truncated, true);
  assert.deepEqual(chunk.includedBlockIds, ["b1", "b2"]);
  assert.ok(chunk.text.includes("[b1]"));
  assert.ok(chunk.text.includes("[b2]"));
  assert.equal(chunk.text.includes("[b3]"), false);

  const partial = buildDocumentChunk(
    [{ id: "b1", kind: "paragraph", text: "а".repeat(200) }],
    80,
  );
  assert.equal(partial.truncated, true);
  assert.deepEqual(partial.includedBlockIds, ["b1"]);
  assert.ok(partial.text.endsWith("[блок обрезан]"));
});

test("parseExtractionResponse: фильтрует источники, поля и сливает дубли", () => {
  const raw = [
    "Вот результат:",
    "```json",
    JSON.stringify({
      fields: [
        { field: "name", value: "  Кофейня «Утро»  ", source_blocks: ["b2", "ghost"], confidence: 0.95 },
        { field: "name", value: "Другое имя", source_blocks: ["b1"], confidence: 0.4 },
        { field: "tone", value: "дружелюбный", source_blocks: ["b3"], confidence: 2 },
        { field: "tone", value: "дружелюбный", source_blocks: ["b4"], confidence: 0.8 },
        { field: "site", value: "utro.example", source_blocks: ["b2", "b2"], confidence: 0.9 },
        { field: "site", value: "без источника", source_blocks: ["b9"], confidence: 1 },
        { field: "unknown", value: "игнор", source_blocks: ["b2"], confidence: 1 },
        { field: "contacts", value: 79990000000, source_blocks: ["b2"], confidence: 0.7 },
        { field: "smm_platforms", value: "", source_blocks: ["b3"], confidence: 1 },
      ],
    }),
    "```",
  ].join("\n");

  const parsed = parseExtractionResponse(raw, ["b1", "b2", "b3", "b4"]);
  assert.ok(parsed);
  assert.deepEqual(
    parsed.map((item) => [item.field, item.value, item.source_blocks, item.confidence]),
    [
      ["name", "Кофейня «Утро»", ["b2"], 0.95],
      ["site", "utro.example", ["b2"], 0.9],
      ["contacts", "79990000000", ["b2"], 0.7],
      ["tone", "дружелюбный", ["b3", "b4"], 1],
    ],
  );

  assert.equal(parseExtractionResponse("не json", ["b1"]), null);
  assert.equal(parseExtractionResponse('{"fields":"нет"}', ["b1"]), null);
  assert.deepEqual(parseExtractionResponse('{"fields":[]}', ["b1"]), []);
});

test("parseExtractionResponse: принимает корневой массив и обрезает значение до лимита", () => {
  const raw = JSON.stringify([
    { field: "name", value: "И".repeat(500), source_blocks: ["b1"], confidence: 0.8 },
  ]);
  const parsed = parseExtractionResponse(raw, ["b1"]);
  assert.ok(parsed);
  assert.equal(parsed[0]?.field, "name");
  assert.equal(parsed[0]?.value.length, 80);
});

test("extractDossier: передаёт скилл и документ, повторяет запрос при плохом JSON", async () => {
  const calls: Array<{ slot: string; system: string; user: string; opts?: unknown }> = [];
  const response = JSON.stringify({
    fields: [
      { field: "name", value: "Кофейня «Утро»", source_blocks: ["b2"], confidence: 0.94 },
      { field: "region", value: "Казань", source_blocks: ["b2"], confidence: 0.9 },
    ],
  });
  const result = await extractDossier(
    {
      file_name: "brief.docx",
      format: "docx",
      dossier: { site: "utro.example" },
      blocks: BLOCKS,
    },
    {
      ask: async (slot, system, user, opts) => {
        calls.push({ slot, system, user, opts });
        if (calls.length === 1) return "Извините, не могу вернуть JSON";
        return response;
      },
    },
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.slot, "orchestration");
  assert.ok(calls[0]?.system.includes("Контракт ответа"));
  assert.ok(calls[0]?.system.includes("dossier-import") || calls[0]?.system.includes("тимлид"));
  assert.ok(calls[0]?.user.includes("[b2] Текст"));
  assert.ok(calls[0]?.user.includes("ТЕКУЩЕЕ ДОСЬЕ"));
  assert.ok(calls[1]?.user.includes("Предыдущий ответ не распознан"));
  assert.deepEqual(calls[0]?.opts, { maxTokens: 2400, temperature: 0 });
  assert.deepEqual(result, {
    truncated: false,
    fields: [
      { field: "name", value: "Кофейня «Утро»", source_blocks: ["b2"], confidence: 0.94 },
      { field: "region", value: "Казань", source_blocks: ["b2"], confidence: 0.9 },
    ],
  });
});

test("extractDossier: ошибка модели или два плохих JSON дают ExtractionFailedError", async () => {
  await assert.rejects(
    () =>
      extractDossier(
        { blocks: BLOCKS },
        {
          ask: async () => {
            throw new Error("провайдер недоступен");
          },
        },
      ),
    (err: unknown) => err instanceof ExtractionFailedError && err.message.includes("провайдер"),
  );

  let count = 0;
  await assert.rejects(
    () =>
      extractDossier(
        { blocks: BLOCKS },
        {
          ask: async () => {
            count += 1;
            return "не JSON";
          },
        },
      ),
    (err: unknown) => err instanceof ExtractionFailedError && err.message === "invalid_json",
  );
  assert.equal(count, 2);

  await assert.rejects(
    () => extractDossier({ blocks: [] }, { ask: async () => "{}" }),
    (err: unknown) => err instanceof ExtractionInputError && err.code === "empty_document",
  );
});

test("промпты: скилл дополнен контрактом, обрезанный документ помечен", () => {
  const req = parseExtractRequest({
    file_name: "brief.docx",
    blocks: [
      { id: "b1", kind: "paragraph", text: "Кофейня «Утро»" },
      { id: "b2", kind: "paragraph", text: "x".repeat(20_000) },
    ],
  });
  const system = buildExtractionSystemPrompt();
  assert.ok(system.includes('"field"'));
  assert.ok(system.includes("source_blocks"));
  assert.ok(system.includes("dossier-import") || system.includes("тимлид"));

  const chunk = buildDocumentChunk(req.blocks);
  const user = buildExtractionUserPrompt(req, chunk);
  assert.ok(chunk.truncated);
  assert.ok(user.includes("документ показан не полностью"));
});
