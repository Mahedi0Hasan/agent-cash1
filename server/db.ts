// Database: Drizzle ORM over libSQL (Turso in production, local file in dev).
//
// Set TURSO_DATABASE_URL + TURSO_AUTH_TOKEN on Vercel so the hisab persists.
// Without them it falls back to a local file database (file:local.db) so
// local dev runs with zero setup. On Vercel without Turso env vars the
// connection fails loudly instead of silently using ephemeral storage.
//
// Tables are created idempotently on first use, so a fresh Turso database
// works without running migrations by hand. The app starts empty — no
// seeded rows; this is a real money ledger.
//
// Schema v2 added email/password auth: users/sessions/password_resets
// tables and a user_id owner on every hisab row. Live databases from v1
// (single-user, PRIMARY KEY(date)) are migrated in place on first use:
// the date-keyed tables are rebuilt with PRIMARY KEY(user_id, date) and
// existing rows keep user_id NULL until the first signup claims them.
// The migration is guarded by a schema_meta version row plus per-table
// column checks, so it is safe to re-run after a partial failure.

// NOTE: on Vercel everything database-related must come from the "/web"
// entries ("@libsql/client/web", "drizzle-orm/libsql/web") — pure HTTP,
// no native binary. The default Node entries load the native `libsql`
// package (drizzle-orm/libsql's driver imports it too), which crashes
// Vercel serverless functions at import time (FUNCTION_INVOCATION_FAILED).
// The native entries are only loaded for the local file-database
// fallback in dev, via dynamic import so they never load on Vercel.

import type { LibSQLDatabase } from "drizzle-orm/libsql/driver-core";
import * as schema from "./schema.js";

export type Db = LibSQLDatabase<typeof schema>;

const SCHEMA_VERSION = 2;

const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS schema_meta (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS password_resets (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     used_at INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS day_sheets (
     user_id INTEGER,
     date TEXT NOT NULL,
     opening_paisa INTEGER NOT NULL DEFAULT 0,
     counted_cash_paisa INTEGER,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, date)
   )`,
  `CREATE TABLE IF NOT EXISTS transactions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER,
     date TEXT NOT NULL,
     type TEXT NOT NULL,
     amount_paisa INTEGER NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS opening_closing (
     user_id INTEGER,
     date TEXT NOT NULL,
     opening_paisa INTEGER,
     agent_give_paisa INTEGER,
     agent_took_paisa INTEGER,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, date)
   )`,
  `CREATE TABLE IF NOT EXISTS grand_balance (
     user_id INTEGER,
     date TEXT NOT NULL,
     input_grand_paisa INTEGER,
     locked INTEGER NOT NULL DEFAULT 0,
     mother_paisa INTEGER,
     cash_register_paisa INTEGER,
     office_commission_paisa INTEGER,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, date)
   )`,
  `CREATE TABLE IF NOT EXISTS cash_register (
     user_id INTEGER,
     date TEXT NOT NULL,
     input_paisa INTEGER,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, date)
   )`,
  `CREATE TABLE IF NOT EXISTS cash_register_lines (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER,
     date TEXT NOT NULL,
     name TEXT NOT NULL DEFAULT '',
     amount_paisa INTEGER NOT NULL DEFAULT 0,
     sort INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS note_counts (
     user_id INTEGER,
     date TEXT NOT NULL,
     denomination INTEGER NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, date, denomination)
   )`,
];

// v1 -> v2: tables whose PRIMARY KEY was (date) or (date, denomination)
// cannot gain a per-user key via ALTER, so they are rebuilt. `columns`
// are the v1 columns copied across; user_id starts NULL (unclaimed).
const REBUILDS: { table: string; ddl: string; columns: string }[] = [
  {
    table: "day_sheets",
    ddl: `CREATE TABLE day_sheets_new (
       user_id INTEGER,
       date TEXT NOT NULL,
       opening_paisa INTEGER NOT NULL DEFAULT 0,
       counted_cash_paisa INTEGER,
       updated_at INTEGER NOT NULL,
       PRIMARY KEY (user_id, date)
     )`,
    columns: "date, opening_paisa, counted_cash_paisa, updated_at",
  },
  {
    table: "opening_closing",
    ddl: `CREATE TABLE opening_closing_new (
       user_id INTEGER,
       date TEXT NOT NULL,
       opening_paisa INTEGER,
       agent_give_paisa INTEGER,
       agent_took_paisa INTEGER,
       updated_at INTEGER NOT NULL,
       PRIMARY KEY (user_id, date)
     )`,
    columns: "date, opening_paisa, agent_give_paisa, agent_took_paisa, updated_at",
  },
  {
    table: "grand_balance",
    ddl: `CREATE TABLE grand_balance_new (
       user_id INTEGER,
       date TEXT NOT NULL,
       input_grand_paisa INTEGER,
       locked INTEGER NOT NULL DEFAULT 0,
       mother_paisa INTEGER,
       cash_register_paisa INTEGER,
       office_commission_paisa INTEGER,
       updated_at INTEGER NOT NULL,
       PRIMARY KEY (user_id, date)
     )`,
    columns:
      "date, input_grand_paisa, locked, mother_paisa, cash_register_paisa, office_commission_paisa, updated_at",
  },
  {
    table: "cash_register",
    ddl: `CREATE TABLE cash_register_new (
       user_id INTEGER,
       date TEXT NOT NULL,
       input_paisa INTEGER,
       updated_at INTEGER NOT NULL,
       PRIMARY KEY (user_id, date)
     )`,
    columns: "date, input_paisa, updated_at",
  },
  {
    table: "note_counts",
    ddl: `CREATE TABLE note_counts_new (
       user_id INTEGER,
       date TEXT NOT NULL,
       denomination INTEGER NOT NULL,
       count INTEGER NOT NULL DEFAULT 0,
       PRIMARY KEY (user_id, date, denomination)
     )`,
    columns: "date, denomination, count",
  },
];

// v1 -> v2: id-keyed tables only need the owner column added.
const ADD_USER_ID = ["transactions", "cash_register_lines"];

interface RawClient {
  execute(
    stmt: string | { sql: string; args?: (string | number | null)[] },
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

async function tableColumns(client: RawClient, table: string): Promise<string[]> {
  const res = await client.execute(`PRAGMA table_info(${table})`);
  return res.rows.map((r) => String(r.name));
}

async function migrate(client: RawClient): Promise<void> {
  await client.execute(
    `CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  );
  const ver = await client.execute({
    sql: "SELECT value FROM schema_meta WHERE key = 'version'",
  });
  const current = Number(ver.rows[0]?.value ?? 0);

  if (current < SCHEMA_VERSION) {
    for (const { table, ddl, columns } of REBUILDS) {
      const cols = await tableColumns(client, table);
      if (cols.length === 0 || cols.includes("user_id")) continue; // fresh or already migrated
      await client.execute(`DROP TABLE IF EXISTS ${table}_new`);
      await client.execute(ddl);
      await client.execute(
        `INSERT INTO ${table}_new (${columns}) SELECT ${columns} FROM ${table}`,
      );
      await client.execute(`DROP TABLE ${table}`);
      await client.execute(`ALTER TABLE ${table}_new RENAME TO ${table}`);
    }
    for (const table of ADD_USER_ID) {
      const cols = await tableColumns(client, table);
      if (cols.length > 0 && !cols.includes("user_id")) {
        await client.execute(`ALTER TABLE ${table} ADD COLUMN user_id INTEGER`);
      }
    }
  }

  for (const sql of CREATE_TABLES) {
    await client.execute(sql);
  }

  if (current < SCHEMA_VERSION) {
    await client.execute({
      sql: "INSERT INTO schema_meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      args: [String(SCHEMA_VERSION)],
    });
  }
}

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const url = process.env.TURSO_DATABASE_URL;
      const authToken = process.env.TURSO_AUTH_TOKEN;
      if (url || process.env.VERCEL) {
        if (!url) {
          console.warn(
            "TURSO_DATABASE_URL is not set — hisab data will NOT persist. " +
              "Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.",
          );
        }
        const { createClient } = await import("@libsql/client/web");
        const { drizzle } = await import("drizzle-orm/libsql/web");
        const client = createClient({
          url: url ?? "libsql://invalid.invalid",
          authToken,
        });
        await migrate(client as RawClient);
        return drizzle(client, { schema });
      }
      // Local dev only: native client + file database, zero setup.
      const { createClient } = await import("@libsql/client");
      const { drizzle } = await import("drizzle-orm/libsql");
      const client = createClient({ url: "file:local.db" });
      await migrate(client as RawClient);
      return drizzle(client, { schema }) as Db;
    })();
  }
  return dbPromise;
}
