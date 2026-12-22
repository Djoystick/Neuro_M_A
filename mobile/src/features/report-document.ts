/** Wire-контракт отчёта приложения. Сервер и приложение проверяют одну и ту же форму
 * независимо: мобильная сборка не должна импортировать серверный исходник. */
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

export type ReportDocument = {
  version: 1;
  kind: "smm";
  title: string;
  publications: SmmPublication[];
  manualChecks: string[];
};

export type SavedReport = {
  document: ReportDocument;
  checked: number[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isPublication(value: unknown, index: number): value is SmmPublication {
  if (!isRecord(value) || value.id !== index + 1 || !isTextList(value.review)) return false;
  const { week, day, platform, rubric, topic, format, cta, body } = value;
  return typeof week === "string" && typeof day === "string"
    && typeof platform === "string" && typeof rubric === "string"
    && typeof topic === "string" && Boolean(topic.trim())
    && typeof format === "string" && typeof cta === "string"
    && typeof body === "string" && Boolean(body.trim());
}

export function readReportDocument(value: unknown): ReportDocument | null {
  if (
    !isRecord(value) || value.version !== 1 || value.kind !== "smm"
    || typeof value.title !== "string" || !value.title.trim()
    || !isTextList(value.manualChecks) || !value.manualChecks.length
    || !Array.isArray(value.publications) || !value.publications.length
    || !value.publications.every(isPublication)
  ) return null;
  return {
    version: 1,
    kind: "smm",
    title: value.title,
    publications: value.publications,
    manualChecks: value.manualChecks,
  };
}

/** Старые и неподдерживаемые документы оставляем существующему HTML-предпросмотру. */
export function readSavedReport(json: string | undefined): SavedReport | null {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const document = readReportDocument(value.document);
  if (!document) return null;
  const checked = new Set<number>();
  if (Array.isArray(value.checked)) {
    for (const index of value.checked) {
      if (Number.isInteger(index) && index >= 0 && index < document.manualChecks.length) checked.add(index);
    }
  }
  return { document, checked: [...checked] };
}

function channelLabel(platform: string): string {
  const trimmed = platform.trim();
  if (/^(vk|вк|вконтакте)$/i.test(trimmed)) return "ВКонтакте";
  if (/^(telegram|телеграм|тг)$/i.test(trimmed)) return "Telegram";
  return trimmed || "Не указана";
}

/** Распределение считается по всему плану; фильтр меняет только календарь. */
export function smmCalendar(publications: readonly SmmPublication[], channel: string | null) {
  const counts = new Map<string, number>();
  const groups = new Map<string, SmmPublication[]>();
  let needsReview = 0;
  for (const post of publications) {
    const label = channelLabel(post.platform);
    counts.set(label, (counts.get(label) ?? 0) + 1);
    if (post.review.length > 0) needsReview++;
    if (channel !== null && channel !== label) continue;
    const group = groups.get(post.week);
    if (group) group.push(post);
    else groups.set(post.week, [post]);
  }
  const channels = Array.from(counts, ([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ru"));
  const weeks = Array.from(groups, ([label, posts]) => ({ label, posts }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru", { numeric: true }));
  return { channels, weeks, needsReview };
}
