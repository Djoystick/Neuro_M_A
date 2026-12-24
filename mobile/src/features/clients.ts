import type {
  ClientWithProjects,
  LocalChecklist,
  LocalClient,
  LocalProject,
} from "@/db/types";

export const DEMO_CLIENT_ID = "demo_client";
export const DEMO_PROJECT_SITE_ID = "demo_project_site";
export const DEMO_PROJECT_SOCIAL_ID = "demo_project_social";

export const EMPTY_CHECKLIST: LocalChecklist = {
  hasClient: false,
  hasDossier: false,
  hasDocument: false,
  hasRun: false,
  hasReport: false,
};

export function buildClientTree(
  clients: LocalClient[],
  projects: LocalProject[],
): ClientWithProjects[] {
  const projectsByClient = new Map<string, LocalProject[]>();
  for (const project of projects) {
    const bucket = projectsByClient.get(project.clientId);
    if (bucket) {
      bucket.push(project);
    } else {
      projectsByClient.set(project.clientId, [project]);
    }
  }

  return [...clients]
    .sort(
      (a, b) =>
        b.updatedAt - a.updatedAt ||
        a.name.localeCompare(b.name, "ru", { sensitivity: "base" }),
    )
    .map((client) => ({
      ...client,
      projects: [...(projectsByClient.get(client.id) ?? [])].sort(
        (a, b) =>
          a.createdAt - b.createdAt ||
          a.name.localeCompare(b.name, "ru", { sensitivity: "base" }),
      ),
    }));
}

export type ChecklistItemId =
  | "client"
  | "dossier"
  | "document"
  | "run"
  | "report";

export type ChecklistItem = {
  id: ChecklistItemId;
  title: string;
  done: boolean;
  available: boolean;
};

export function buildChecklist(state: LocalChecklist): ChecklistItem[] {
  return [
    {
      id: "client",
      title: "Создать клиента",
      done: state.hasClient,
      available: true,
    },
    {
      id: "dossier",
      title: "Заполнить досье",
      done: state.hasDossier,
      available: state.hasClient,
    },
    {
      id: "document",
      title: "Импортировать документ",
      done: state.hasDocument,
      available: state.hasClient,
    },
    {
      id: "run",
      title: "Запустить сотрудника",
      done: state.hasRun,
      available: state.hasClient,
    },
    {
      id: "report",
      title: "Открыть отчёт и экспорт",
      done: state.hasReport,
      available: state.hasReport,
    },
  ];
}
