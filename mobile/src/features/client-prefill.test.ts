import assert from "node:assert/strict";
import test from "node:test";

import type { PrefillClientResponse } from "@/lib/api";

import {
  appendCompetitorLines,
  competitorLine,
  dossierValuesFromPrefill,
  extractedFieldsFromPrefill,
  lowConfidenceFields,
  prefillExtraAnswers,
} from "./client-prefill";
import { dossierSourceLabel, encodeDossierSource, decodeDossierSource } from "./dossier";

const PREFILL: PrefillClientResponse = {
  dossier: {
    name: "Чек-Горит",
    business: "  Автоэлектрик, выездной ремонт  ",
    region: "Алчевск",
    site: "https://chekgorit.ru",
    contacts: "+7 959 299-31-30",
    smm_platforms: "vk.ru/chekgorit, t.me/chekgorit",
    smm_topics: "советы, кейсы",
    tone: "деловой, на «вы»",
    notes: "Работает с 2014 года",
  },
  confidence: {
    name: 0.95,
    business: 0.62,
    region: 0.9,
    contacts: 0.8,
  },
  sources: ["https://chekgorit.ru", "https://vk.ru/chekgorit"],
  socials: [],
};

test("prefill values are normalized into dossier fields", () => {
  const values = dossierValuesFromPrefill(PREFILL);
  assert.equal(values.name, "Чек-Горит");
  assert.equal(values.business, "Автоэлектрик, выездной ремонт");
  assert.equal(values.contacts, "+7 959 299-31-30");
  assert.equal(values.tone, "деловой, на «вы»");
  assert.deepEqual(lowConfidenceFields(PREFILL.confidence, values), ["business"]);

  const extracted = extractedFieldsFromPrefill(PREFILL);
  assert.equal(extracted.length, 9);
  assert.deepEqual(extracted.find((item) => item.field === "business"), {
    field: "business",
    value: "Автоэлектрик, выездной ремонт",
    sourceBlocks: [],
    confidence: 0.62,
  });
});

test("extra prefill answers skip core client fields and carry prefill source", () => {
  const values = dossierValuesFromPrefill(PREFILL);
  const answers = prefillExtraAnswers(values, 777);
  assert.deepEqual(
    answers.map((answer) => answer.field),
    ["site", "contacts", "smm_platforms", "smm_topics", "tone"],
  );
  assert.deepEqual(answers[0]?.source, { kind: "prefill", at: 777 });
  assert.equal(dossierSourceLabel({ kind: "prefill", at: 1 }), "Собрано автоматически");
  assert.deepEqual(
    decodeDossierSource(encodeDossierSource({ kind: "prefill", at: 123 })),
    { kind: "prefill", at: 123 },
  );
});

test("competitor candidates append without duplicate urls and respect the limit", () => {
  const candidate = {
    name: "АвтоДиагност",
    url: "https://vk.ru/autodiagnost",
    platform: "vk",
    reasons: ["совпадает регион: алчевск", "та же услуга: автоэлектрик"],
  };
  assert.equal(
    competitorLine(candidate),
    "АвтоДиагност | https://vk.ru/autodiagnost | совпадает регион: алчевск",
  );
  const first = appendCompetitorLines("Старый | vk.ru/old | старая", [candidate]);
  assert.equal(first.split("\n").length, 2);
  const second = appendCompetitorLines(first, [candidate]);
  assert.equal(second, first);
  const bounded = appendCompetitorLines("", [candidate], 20);
  assert.equal(bounded.length <= 20, true);
});
