import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDossierDiff,
  buildExtractPayload,
  decodeDossierSource,
  dossierProgress,
  encodeDossierSource,
  interviewAnswer,
  normalizeExtractedFields,
  selectedDossierAnswers,
} from "./dossier";

test("source encoding round-trips and falls back to manual", () => {
  const source = {
    kind: "document" as const,
    fileName: "brief.xlsx",
    sha256: "a".repeat(64),
    blocks: ["p1", "p2"],
    at: 123,
  };
  assert.deepEqual(decodeDossierSource(encodeDossierSource(source)), source);
  assert.deepEqual(decodeDossierSource("legacy"), { kind: "manual" });
  assert.deepEqual(decodeDossierSource(JSON.stringify({ kind: "unknown" })), {
    kind: "manual",
  });
});

test("extraction fields map source ids, dedupe by confidence and drop noise", () => {
  const fields = normalizeExtractedFields(
    [
      {
        field: "business",
        value: "  Кофейня  ",
        source_blocks: ["b1", "missing"],
        confidence: 0.4,
      },
      {
        field: "business",
        value: "Кофейня и пекарня",
        source_blocks: ["b2", "b2"],
        confidence: 1.4,
      },
      { field: "unknown", value: "x", confidence: 1 },
      { field: "site", value: "   ", confidence: 1 },
      { field: "tone", value: "Дружелюбный", source_blocks: "bad", confidence: -2 },
    ],
    { b1: "p1", b2: "p2" },
  );
  assert.deepEqual(fields, [
    {
      field: "business",
      value: "Кофейня и пекарня",
      sourceBlocks: ["p2"],
      confidence: 1,
    },
    {
      field: "tone",
      value: "Дружелюбный",
      sourceBlocks: [],
      confidence: 0,
    },
  ]);
});

test("diff preselects new fields and leaves replacements unchecked", () => {
  const diff = buildDossierDiff(
    { name: "Кофейня", business: "Кофе" },
    [
      {
        field: "name",
        value: "Кофейня",
        sourceBlocks: ["p1"],
        confidence: 0.9,
      },
      {
        field: "business",
        value: "Кофе и десерты",
        sourceBlocks: ["p2"],
        confidence: 0.8,
      },
      {
        field: "region",
        value: "Казань",
        sourceBlocks: ["p3"],
        confidence: 0.7,
      },
    ],
  );
  assert.equal(diff.length, 2);
  assert.equal(diff[0]?.field, "business");
  assert.equal(diff[0]?.kind, "replace");
  assert.equal(diff[0]?.selected, false);
  assert.equal(diff[1]?.field, "region");
  assert.equal(diff[1]?.kind, "new");
  assert.equal(diff[1]?.selected, true);

  const answers = selectedDossierAnswers(
    diff,
    { fileName: "brief.pdf", sha256: "b".repeat(64) },
    555,
  );
  assert.equal(answers.length, 1);
  assert.equal(answers[0]?.field, "region");
  assert.deepEqual(answers[0]?.source, {
    kind: "document",
    fileName: "brief.pdf",
    sha256: "b".repeat(64),
    blocks: ["p3"],
    at: 555,
  });
});

test("extract payload excludes blocks, trims by budget and maps ids", () => {
  const payload = buildExtractPayload(
    {
      fileName: "brief.html",
      format: "html",
      sha256: "c".repeat(64),
      document: {
        blocks: [
          { id: "p1", kind: "paragraph", text: "x".repeat(20) },
          { id: "p2", kind: "paragraph", text: "y".repeat(20) },
          { id: "p3", kind: "paragraph", text: "z".repeat(20) },
        ],
      },
    },
    ["p2"],
    { name: " Клиент ", business: "   ", site: "example.ru" },
    { maxTotalChars: 15, maxBlockChars: 10 },
  );
  assert.equal(payload.request.file_name, "brief.html");
  assert.deepEqual(payload.request.dossier, {
    name: "Клиент",
    site: "example.ru",
  });
  assert.deepEqual(
    payload.request.blocks.map((block) => ({
      id: block.id,
      text: block.kind === "paragraph" ? block.text : "",
    })),
    [
      { id: "b1", text: "x".repeat(10) },
      { id: "b2", text: "z".repeat(5) },
    ],
  );
  assert.deepEqual(payload.sourceMap, { b1: "p1", b2: "p3" });
  assert.equal(payload.truncatedLocally, true);
});

test("interview answer and progress track dossier fields", () => {
  const answer = interviewAnswer("competitors", "  Иванов и партнёры ", 42);
  assert.equal(answer.value, "Иванов и партнёры");
  assert.deepEqual(answer.source, { kind: "interview", at: 42 });

  const progress = dossierProgress({
    name: "Клиент",
    business: "Услуги",
  });
  assert.equal(progress.filled, 2);
  assert.equal(progress.total, 11);
  assert.equal(progress.missing.includes("competitors"), true);
  assert.equal(progress.missing.includes("name"), false);
});
