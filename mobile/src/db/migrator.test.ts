import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { journal, migrations } from "./migrations.generated";
import { applyLocalMigrations } from "./migrator";

type MigrationClient = Parameters<typeof applyLocalMigrations>[0];

function sqliteClient(db: DatabaseSync): MigrationClient {
  const execute = async (query: string, params: unknown[] = []) => {
    if (/^\s*select/i.test(query)) {
      return {
        rows: db.prepare(query).all(...(params as never[])) as Array<
          Record<string, unknown>
        >,
        rowsAffected: 0,
      };
    }
    const result = db.prepare(query).run(...(params as never[]));
    return {
      rows: [],
      rowsAffected: Number(result.changes),
      insertId: Number(result.lastInsertRowid),
    };
  };

  const executeBatch = async (
    commands: Array<[string] | [string, unknown[]]>,
  ) => {
    db.exec("BEGIN");
    try {
      for (const command of commands) {
        const [sql, params] = command;
        if (params) {
          db.prepare(sql).run(...(params as never[]));
        } else {
          db.prepare(sql).run();
        }
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { rowsAffected: 0 };
  };

  return { execute, executeBatch } as unknown as MigrationClient;
}

function tableNames(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => String((row as { name: string }).name));
}

function migrationRows(db: DatabaseSync): Array<Record<string, unknown>> {
  return db
    .prepare("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at")
    .all() as Array<Record<string, unknown>>;
}

test("applies fresh database migrations and records them once", async () => {
  const db = new DatabaseSync(":memory:");
  const client = sqliteClient(db);

  await applyLocalMigrations(client);

  const tables = tableNames(db);
  for (const table of [
    "clients",
    "dossier_answers",
    "imported_documents",
    "onboarding_state",
    "profiles",
    "projects",
    "reports",
    "runs",
  ]) {
    assert.ok(tables.includes(table), `missing table ${table}`);
  }
  const rows = migrationRows(db);
  assert.equal(rows.length, journal.entries.length);
  assert.equal(
    Number(rows[rows.length - 1].created_at),
    journal.entries[journal.entries.length - 1].when,
  );

  await applyLocalMigrations(client);
  assert.equal(migrationRows(db).length, journal.entries.length);
});

test("recovers database whose tables exist without migration record", async () => {
  const db = new DatabaseSync(":memory:");
  const entry = journal.entries[0];
  const sql = migrations[`m${String(entry.idx).padStart(4, "0")}`];
  assert.ok(sql);
  for (const statement of sql.split("--> statement-breakpoint")) {
    const trimmed = statement.trim();
    if (trimmed) db.exec(trimmed);
  }
  db.prepare(
    "INSERT INTO clients (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)",
  ).run("client-1", "Северный сад", 1, 1);

  await applyLocalMigrations(sqliteClient(db));

  const rows = migrationRows(db);
  assert.equal(rows.length, journal.entries.length);
  assert.equal(
    Number(rows[rows.length - 1].created_at),
    journal.entries[journal.entries.length - 1].when,
  );
  const saved = db
    .prepare("SELECT name FROM clients WHERE id = ?")
    .get("client-1") as { name: string } | undefined;
  assert.equal(saved?.name, "Северный сад");
});

test("recovers partially created schema from failed first migration", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE clients (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    industry text DEFAULT '' NOT NULL,
    city text DEFAULT '' NOT NULL,
    notes text DEFAULT '' NOT NULL,
    created_at integer NOT NULL,
    updated_at integer NOT NULL
  )`);

  await applyLocalMigrations(sqliteClient(db));

  assert.ok(tableNames(db).includes("runs"));
  assert.equal(migrationRows(db).length, journal.entries.length);
});
