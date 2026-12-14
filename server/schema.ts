// Drizzle schema for Agent Banking Hisab.
//
// One day-sheet per user per local calendar date (YYYY-MM-DD). Amounts are
// integer paisa (1 taka = 100 paisa) to avoid float error. Nullable amount
// columns mean "not entered yet" so the agent can point out missing fields.
// The app starts completely empty — no seeded rows; this is a real money
// ledger and only ever shows figures the user entered.
//
// Auth: email + password accounts (scrypt hashes), opaque session tokens
// and password-reset tokens stored only as sha256 hashes (see auth.ts).
// Hisab rows carry user_id; rows from before auth existed have user_id
// NULL until the first signup claims them (see api/auth.ts).

import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/* ---------- auth ---------- */

/** Registered accounts. Email is stored trimmed + lowercased. */
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at").notNull(), // epoch ms
});

/** Login sessions; token_hash is sha256 of the cookie token. */
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: integer("expires_at").notNull(), // epoch ms
  createdAt: integer("created_at").notNull(), // epoch ms
});

/** Forgot-password tokens; single use, 1-hour expiry, stored hashed. */
export const passwordResets = sqliteTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: integer("expires_at").notNull(), // epoch ms
  usedAt: integer("used_at"), // epoch ms, null until redeemed
});

/* ---------- hisab (all rows owned by a user) ---------- */

/** হিসাব page: opening balance + counted cash for the day. */
export const daySheets = sqliteTable(
  "day_sheets",
  {
    userId: integer("user_id"),
    date: text("date").notNull(),
    openingPaisa: integer("opening_paisa").notNull().default(0),
    countedCashPaisa: integer("counted_cash_paisa"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/** হিসাব page ledger entries: deposit / withdrawal / commission / expense. */
export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id"),
  date: text("date").notNull(),
  type: text("type", {
    enum: ["deposit", "withdrawal", "commission", "expense"],
  }).notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Opening – Closing page form. Closing = Opening + Agent give − Agent took. */
export const openingClosing = sqliteTable(
  "opening_closing",
  {
    userId: integer("user_id"),
    date: text("date").notNull(),
    openingPaisa: integer("opening_paisa"),
    agentGivePaisa: integer("agent_give_paisa"),
    agentTookPaisa: integer("agent_took_paisa"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/**
 * Grand Balance মেলানো page.
 * Balance = Mother Balance + Cash Register
 * Total Balance = Balance − Office commission
 * Difference Grand Balance = Input Grand Balance − Total Balance
 * `locked` guards Input Grand Balance (enforced server-side).
 */
export const grandBalance = sqliteTable(
  "grand_balance",
  {
    userId: integer("user_id"),
    date: text("date").notNull(),
    inputGrandPaisa: integer("input_grand_paisa"),
    locked: integer("locked").notNull().default(0),
    motherPaisa: integer("mother_paisa"),
    cashRegisterPaisa: integer("cash_register_paisa"),
    officeCommissionPaisa: integer("office_commission_paisa"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/** Cash Register page header: CASH = Input Cash Register − sum of lines. */
export const cashRegister = sqliteTable(
  "cash_register",
  {
    userId: integer("user_id"),
    date: text("date").notNull(),
    inputPaisa: integer("input_paisa"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/** Cash Register named lines: Name = Amount. */
export const cashRegisterLines = sqliteTable("cash_register_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id"),
  date: text("date").notNull(),
  name: text("name").notNull().default(""),
  amountPaisa: integer("amount_paisa").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

/** নোট গণনা: count per denomination (taka), matched against CASH. */
export const noteCounts = sqliteTable(
  "note_counts",
  {
    userId: integer("user_id"),
    date: text("date").notNull(),
    denomination: integer("denomination").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date, t.denomination] })],
);
