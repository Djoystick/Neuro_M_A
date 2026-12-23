/** Публикация с тем же номером, что и в исходных строках контент-плана. */
export type SmmPublication = {
  id: number;
  week: string;
  day: string;
  platform: string;
  rubric: string;
  topic: string;
  format: string;
  cta: string;
  body: string;
  review: string[];
};

export type SmmSource = { kind: "dossier" | "page" | "search" | "vk"; label: string; url?: string };

/** Wire-формат нативного отчёта. Новые виды добавляются как варианты по kind. */
export type ReportDocument = {
  version: 1;
  kind: "smm";
  title: string;
  publications: SmmPublication[];
  manualChecks: string[];
  brief?: { goal: string; sources: SmmSource[]; notes: string };
};
