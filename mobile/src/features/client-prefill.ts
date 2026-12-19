import type { CompetitorCandidate, PrefillClientResponse } from "@/lib/api";

import {
  DOSSIER_FIELDS,
  DOSSIER_META,
  normalizeDossierValue,
  type DossierAnswerInput,
  type DossierField,
  type DossierValues,
  type ExtractedDossierField,
} from "./dossier";

export const LOW_CONFIDENCE = 0.7;

export function dossierValuesFromPrefill(
  payload: Pick<PrefillClientResponse, "dossier">,
): DossierValues {
  const source = payload.dossier as Record<string, unknown>;
  const values: DossierValues = {};
  for (const field of DOSSIER_FIELDS) {
    const value = normalizeDossierValue(field, source[field]);
    if (value) values[field] = value;
  }
  return values;
}

export function lowConfidenceFields(
  confidence: Record<string, number> | undefined,
  values: DossierValues,
): DossierField[] {
  if (!confidence) return [];
  return DOSSIER_FIELDS.filter((field) => {
    if (!values[field]) return false;
    const score = confidence[field];
    return typeof score === "number" && Number.isFinite(score) && score < LOW_CONFIDENCE;
  });
}

export function extractedFieldsFromPrefill(
  payload: PrefillClientResponse,
): ExtractedDossierField[] {
  const values = dossierValuesFromPrefill(payload);
  return DOSSIER_FIELDS.flatMap((field) => {
    const value = values[field];
    if (!value) return [];
    const rawConfidence = payload.confidence?.[field];
    const confidence =
      typeof rawConfidence === "number" && Number.isFinite(rawConfidence)
        ? Math.min(1, Math.max(0, rawConfidence))
        : 0;
    return [{ field, value, sourceBlocks: [], confidence }];
  });
}

export function prefillCoreValues(values: DossierValues): {
  name: string;
  industry: string;
  city: string;
  notes: string;
} {
  return {
    name: values.name ?? "",
    industry: values.business ?? "",
    city: values.region ?? "",
    notes: values.notes ?? "",
  };
}

export function prefillExtraAnswers(
  values: DossierValues,
  now = Date.now(),
): DossierAnswerInput[] {
  const answers: DossierAnswerInput[] = [];
  for (const field of DOSSIER_FIELDS) {
    if (
      field === "name" ||
      field === "business" ||
      field === "region" ||
      field === "notes"
    ) {
      continue;
    }
    const value = normalizeDossierValue(field, values[field]);
    if (!value) continue;
    answers.push({
      field,
      value,
      source: { kind: "prefill", at: now },
    });
  }
  return answers;
}

export function competitorLine(candidate: CompetitorCandidate): string {
  const fallbackName = candidate.url
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const name = (candidate.name || fallbackName)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 42);
  const url = candidate.url.trim();
  const reason = (
    candidate.reasons.find((item) => item.trim()) ??
    candidate.platform ??
    "похожая услуга"
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return `${name} | ${url} | ${reason}`;
}

export function appendCompetitorLines(
  existing: string,
  candidates: CompetitorCandidate[],
  limit = DOSSIER_META.competitors.limit,
): string {
  const lines = existing
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const haystack = lines.join("\n");
  for (const candidate of candidates) {
    const url = candidate.url.trim();
    if (!url || haystack.includes(url)) continue;
    const line = competitorLine(candidate);
    lines.push(line);
    if (lines.join("\n").length >= limit) break;
  }
  return lines.join("\n").slice(0, limit).trim();
}
