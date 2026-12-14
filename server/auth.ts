// Email + password auth primitives.
//
// Passwords are hashed with node:crypto scrypt (random 16-byte salt,
// stored as "scrypt$<salt b64>$<hash b64>") and verified with
// timingSafeEqual. Session and password-reset tokens are 32 random bytes
// (base64url); only their sha256 hash is stored, so a database leak does
// not hand out live sessions or reset links. Sessions live 30 days in an
// HttpOnly cookie; reset tokens live 1 hour and are single-use.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import * as schema from "./schema.js";
import type { Db } from "./db.js";

export const SESSION_COOKIE = "hisab_session";
export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60; // 30 days
export const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface AuthUser {
  id: number;
  email: string;
}

/* ---------- passwords ---------- */

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (err, derived) =>
      err ? reject(err) : resolve(derived),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1] ?? "", "base64");
  const expected = Buffer.from(parts[2] ?? "", "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = await scryptAsync(password, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/* ---------- tokens ---------- */

function newToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/* ---------- cookies ---------- */

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_S}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eqAt = part.indexOf("=");
    if (eqAt < 0) continue;
    if (part.slice(0, eqAt).trim() === name) {
      return part.slice(eqAt + 1).trim() || null;
    }
  }
  return null;
}

/* ---------- sessions ---------- */

/** Create a session row and return the raw cookie token. */
export async function createSession(db: Db, userId: number): Promise<string> {
  const { token, tokenHash } = newToken();
  const now = Date.now();
  await db.insert(schema.sessions).values({
    tokenHash,
    userId,
    expiresAt: now + SESSION_MAX_AGE_S * 1000,
    createdAt: now,
  });
  return token;
}

/** Resolve the request's session cookie to a user, or null. */
export async function getSessionUser(
  db: Db,
  req: Request,
): Promise<AuthUser | null> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await db
    .select({ id: schema.users.id, email: schema.users.email })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(
      and(
        eq(schema.sessions.tokenHash, hashToken(token)),
        gt(schema.sessions.expiresAt, Date.now()),
      ),
    );
  return row ?? null;
}

export async function destroySession(db: Db, req: Request): Promise<void> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return;
  await db
    .delete(schema.sessions)
    .where(eq(schema.sessions.tokenHash, hashToken(token)));
}

/** Invalidate every session of a user (after a password reset). */
export async function destroyAllSessions(db: Db, userId: number): Promise<void> {
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
}

/* ---------- password resets ---------- */

/** Create a reset token row and return the raw token for the email link. */
export async function createPasswordReset(
  db: Db,
  userId: number,
): Promise<string> {
  const { token, tokenHash } = newToken();
  await db.insert(schema.passwordResets).values({
    tokenHash,
    userId,
    expiresAt: Date.now() + RESET_TTL_MS,
    usedAt: null,
  });
  return token;
}

/**
 * Redeem a reset token: returns the user id when the token exists, is
 * unused and unexpired, marking it used in the same step; otherwise null.
 */
export async function redeemPasswordReset(
  db: Db,
  token: string,
): Promise<number | null> {
  const tokenHash = hashToken(token);
  const [row] = await db
    .select()
    .from(schema.passwordResets)
    .where(
      and(
        eq(schema.passwordResets.tokenHash, tokenHash),
        gt(schema.passwordResets.expiresAt, Date.now()),
        isNull(schema.passwordResets.usedAt),
      ),
    );
  if (!row) return null;
  const updated = await db
    .update(schema.passwordResets)
    .set({ usedAt: Date.now() })
    .where(
      and(
        eq(schema.passwordResets.tokenHash, tokenHash),
        isNull(schema.passwordResets.usedAt),
      ),
    )
    .returning({ userId: schema.passwordResets.userId });
  return updated[0]?.userId ?? null;
}
