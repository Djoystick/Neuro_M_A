import type { DB } from "@op-engineering/op-sqlite";

import { journal, migrations } from "./migrations.generated";

type MigrationClient = Pick<DB, "execute" | "executeBatch">;

const MIGRATIONS_TABLE = "__drizzle_migrations";

/**
 * Runs local migrations without drizzle's op-sqlite migrator.
 * Drizzle's session.transaction() does not await its callback, so COMMIT can
 * race the migration statements and drop the migration record. op-sqlite's
 * executeBatch wraps the whole migration in a real native transaction.
 */
export async function applyLocalMigrations(client: MigrationClient): Promise<void> {
  await client.execute(
    `CREATE TABLE IF NOT EXISTS "${MIGRATIONS_TABLE}" (
      id INTEGER PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )`,
  );

  const applied = await client.execute(
    `SELECT created_at FROM "${MIGRATIONS_TABLE}" ORDER BY created_at DESC LIMIT 1`,
  );
  const lastRow = applied.rows[0];
  const lastCreatedAt = lastRow?.created_at;
  let lastApplied =
    lastCreatedAt === undefined || lastCreatedAt === null
      ? 0
      : Number(lastCreatedAt);

  for (const entry of journal.entries) {
    if (lastApplied >= entry.when) continue;

    const key = `m${String(entry.idx).padStart(4, "0")}`;
    const sqlText = migrations[key];
    if (!sqlText) {
      throw new Error(`Missing migration: ${entry.tag}`);
    }

    const statements = sqlText
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

    await client.executeBatch([
      ...statements.map((statement) => [statement] as [string]),
      [
        `INSERT INTO "${MIGRATIONS_TABLE}" ("hash", "created_at") VALUES (?, ?)`,
        ["", entry.when],
      ],
    ]);
    lastApplied = entry.when;
  }
}
