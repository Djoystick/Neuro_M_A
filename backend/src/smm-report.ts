import { buildReport, type ReportSection } from "./format.ts";
import { platformLabel } from "./content-plan.ts";
import type { ChartSpec } from "./charts.ts";
import type { ReportDocument } from "./report-document.ts";

/** Один документ питает календарь, полные тексты, проверки, графики и цифры обложки. */
export function renderSmmReport(document: ReportDocument): string {
  const { publications, manualChecks, brief } = document;
  const platforms = new Map<string, number>();
  const weeks = new Map<number, number>();
  let flagged = 0;
  for (const post of publications) {
    if (post.review.length) flagged++;
    const label = platformLabel(post.platform);
    platforms.set(label, (platforms.get(label) ?? 0) + 1);
    const week = post.week.match(/недел[яю]\s*(\d+)/i);
    if (week) {
      const n = Number(week[1]);
      weeks.set(n, (weeks.get(n) ?? 0) + 1);
    }
  }
  const sections: ReportSection[] = [
    { label: "Календарь публикаций", calendar: publications },
    { label: "Готовые посты", publications },
    { label: "Источники задания", sources: brief?.sources ?? [] },
  ];
  if (brief?.notes.trim()) sections.push({ label: "Дополнительные материалы", text: brief.notes });
  sections.push({ label: "Что проверить вручную", checks: manualChecks });
  const charts: ChartSpec[] = [];
  if (weeks.size >= 2) {
    charts.push({
      kind: "series",
      title: "Ритм публикаций",
      unit: "",
      note: `публикаций по неделям · всего ${publications.length}`,
      points: [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([week, count]) => ({ label: `нед. ${week}`, value: count })),
    });
  }
  if (platforms.size >= 2) {
    charts.push({
      kind: "share",
      title: "Публикации по площадкам",
      note: "доля по каналам",
      items: [...platforms.entries()].map(([label, value]) => ({ label, value })),
    });
  }
  return buildReport({
    title: document.title,
    subtitle: `Цель: ${brief?.goal || "не указана в документе"}`,
    sections,
    glance: [
      { label: "Тексты в плане", value: publications.length },
      { label: "Без пометок", value: publications.length - flagged },
      { label: "Нужно уточнить", value: flagged },
      { label: "Пункты ручной проверки", value: manualChecks.length },
    ],
    charts,
  });
}
