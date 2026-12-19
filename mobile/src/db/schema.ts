import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Local-only SQLCipher database. Everything here lives on the phone;
 * no client dossiers or reports are stored on the VDS.
 */

export const onboardingState = sqliteTable("onboarding_state", {
  id: integer("id").primaryKey(),
  currentStep: text("current_step").notNull().default("welcome"),
  completedSteps: text("completed_steps").notNull().default("[]"),
  completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  updatedAt: integer("updated_at").notNull(),
});

export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey(),
  displayName: text("display_name").notNull().default(""),
  role: text("role").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const clients = sqliteTable("clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  industry: text("industry").notNull().default(""),
  city: text("city").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("projects_client_idx").on(table.clientId)],
);

export const dossierAnswers = sqliteTable(
  "dossier_answers",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    source: text("source").notNull().default("manual"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("dossier_answers_client_idx").on(table.clientId)],
);

export const importedDocuments = sqliteTable(
  "imported_documents",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    fileName: text("file_name").notNull(),
    format: text("format").notNull().default(""),
    mimeType: text("mime_type").notNull().default(""),
    sizeBytes: integer("size_bytes").notNull().default(0),
    sha256: text("sha256").notNull().default(""),
    title: text("title").notNull().default(""),
    documentJson: text("document_json").notNull().default(""),
    excludedBlockIds: text("excluded_block_ids").notNull().default("[]"),
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull().default(0),
  },
  (table) => [index("imported_documents_client_idx").on(table.clientId)],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    agent: text("agent").notNull(),
    kind: text("kind").notNull().default(""),
    status: text("status").notNull().default("queued"),
    model: text("model").notNull().default(""),
    input: text("input").notNull().default(""),
    serverJobId: text("server_job_id").notNull().default(""),
    stepsJson: text("steps_json").notNull().default("[]"),
    progressPercent: integer("progress_percent").notNull().default(0),
    progressLabel: text("progress_label").notNull().default(""),
    error: text("error").notNull().default(""),
    resultText: text("result_text").notNull().default(""),
    fullText: text("full_text").notNull().default(""),
    manualChecksJson: text("manual_checks_json").notNull().default("[]"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull().default(0),
    finishedAt: integer("finished_at"),
  },
  (table) => [
    index("runs_project_idx").on(table.projectId),
    index("runs_client_idx").on(table.clientId),
  ],
);

export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").references(() => runs.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    kind: text("kind").notNull().default("report"),
    html: text("html").notNull().default(""),
    json: text("json").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("reports_run_idx").on(table.runId)],
);

export const schema = {
  onboardingState,
  profiles,
  clients,
  projects,
  dossierAnswers,
  importedDocuments,
  runs,
  reports,
};
