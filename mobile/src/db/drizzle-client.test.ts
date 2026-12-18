import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/op-sqlite";

import { adaptClientForDrizzle } from "./drizzle-client";
import { clients, onboardingState, profiles, projects, schema } from "./schema";

type RawQueryResult = {
  rows: Array<Record<string, unknown>>;
  rawRows: unknown[][];
  columnNames: string[];
  rowsAffected: number;
  insertId?: number;
};

/**
 * Minimal op-sqlite 19-compatible client backed by node:sqlite.
 * execute/executeRawAsync return the same result shape as op-sqlite 19.
 */
function opSqlite19Client(db: DatabaseSync) {
  const run = async (
    query: string,
    params: unknown[] = [],
  ): Promise<RawQueryResult> => {
    if (/^\s*(select|with|pragma)\b/i.test(query)) {
      const rows = db.prepare(query).all(...(params as never[])) as Array<
        Record<string, unknown>
      >;
      const columnNames = rows.length > 0 ? Object.keys(rows[0]!) : [];
      const rawRows = rows.map((row) => columnNames.map((name) => row[name]));
      return { rows, rawRows, columnNames, rowsAffected: 0 };
    }
    const info = db.prepare(query).run(...(params as never[]));
    return {
      rows: [],
      rawRows: [],
      columnNames: [],
      rowsAffected: Number(info.changes),
      insertId: Number(info.lastInsertRowid),
    };
  };

  return {
    executeRawAsync: run,
    executeAsync: run,
    execute: run,
  };
}

function createDb(adapted: boolean) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(`
    CREATE TABLE onboarding_state (
      id INTEGER PRIMARY KEY NOT NULL,
      current_step TEXT NOT NULL DEFAULT 'welcome',
      completed_steps TEXT NOT NULL DEFAULT '[]',
      completed INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE profiles (
      id INTEGER PRIMARY KEY NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE clients (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      industry TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE projects (
      id TEXT PRIMARY KEY NOT NULL,
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  const fake = opSqlite19Client(sqlite);
  const client = adapted
    ? adaptClientForDrizzle(fake as never)
    : (fake as never);
  return drizzle(client, { schema });
}

test("adapter makes Drizzle typed reads see inserted profile", async () => {
  const db = createDb(true);
  const now = Date.now();
  await db
    .insert(profiles)
    .values({
      id: 1,
      displayName: "Алексей",
      role: "Маркетинг",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: profiles.id,
      set: { displayName: "Алексей", role: "Маркетинг", updatedAt: now },
    });

  const row = await db.select().from(profiles).where(eq(profiles.id, 1)).get();
  assert.deepEqual(row, {
    id: 1,
    displayName: "Алексей",
    role: "Маркетинг",
    createdAt: now,
    updatedAt: now,
  });
});

test("adapter preserves onboarding rows across update and read", async () => {
  const db = createDb(true);
  const now = Date.now();
  await db
    .insert(onboardingState)
    .values({
      id: 1,
      currentStep: "welcome",
      completedSteps: "[]",
      completed: false,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: onboardingState.id,
      set: {
        currentStep: "welcome",
        completedSteps: "[]",
        completed: false,
        updatedAt: now,
      },
    });

  await db
    .insert(onboardingState)
    .values({
      id: 1,
      currentStep: "profile",
      completedSteps: '["welcome"]',
      completed: true,
      updatedAt: now + 1,
    })
    .onConflictDoUpdate({
      target: onboardingState.id,
      set: {
        currentStep: "profile",
        completedSteps: '["welcome"]',
        completed: true,
        updatedAt: now + 1,
      },
    });

  const row = await db
    .select()
    .from(onboardingState)
    .where(eq(onboardingState.id, 1))
    .get();
  assert.equal(row?.currentStep, "profile");
  assert.equal(row?.completedSteps, '["welcome"]');
  assert.equal(row?.completed, true);
});

test("adapter stores clients/projects and cascades project deletion", async () => {
  const db = createDb(true);
  const now = Date.now();
  await db.insert(clients).values({
    id: "client_1",
    name: "Кофейня",
    industry: "Общепит",
    city: "Москва",
    notes: "",
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(projects).values({
    id: "project_1",
    clientId: "client_1",
    name: "Сайт",
    status: "active",
    createdAt: now,
    updatedAt: now,
  });

  const loaded = await db
    .select()
    .from(projects)
    .where(eq(projects.clientId, "client_1")).all();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]?.name, "Сайт");

  await db.delete(clients).where(eq(clients.id, "client_1"));
  const leftover = await db
    .select()
    .from(projects)
    .where(eq(projects.clientId, "client_1")).all();
  assert.equal(leftover.length, 0);
});
