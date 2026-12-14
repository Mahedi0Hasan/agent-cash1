// Vercel serverless API route: email + password auth.
// POST /api/auth  { "action": "signup" | "login" | "logout" | "me" |
//                   "forgot" | "reset", ... }
// Sessions ride in the HttpOnly `hisab_session` cookie (see server/auth.ts).
// Forgot-password emails go through Resend (RESEND_API_KEY); without the
// key the route still answers generically and logs a server warning, so
// account existence and server config never leak to the client.

import { z, ZodError } from "zod";
import { count, eq, isNull } from "drizzle-orm";
import { getDb, type Db } from "../server/db.js";
import * as schema from "../server/schema.js";
import {
  clearSessionCookie,
  createPasswordReset,
  createSession,
  destroyAllSessions,
  destroySession,
  getSessionUser,
  hashPassword,
  redeemPasswordReset,
  sessionCookie,
  verifyPassword,
} from "../server/auth.js";

export const config = { runtime: "nodejs" };

function json(body: unknown, status = 200, cookie?: string): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
  };
  if (cookie) headers["set-cookie"] = cookie;
  return new Response(JSON.stringify(body), { status, headers });
}

const emailArg = z
  .string()
  .trim()
  .toLowerCase()
  .email("সঠিক ইমেইল দাও।")
  .max(254);
const passwordArg = z
  .string()
  .min(8, "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।")
  .max(200);

/* ---------- best-effort rate limiting (per warm instance) ---------- */

const attempts = new Map<string, { count: number; resetAt: number }>();

function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || "unknown";
}

/* ---------- first-signup claim of pre-auth rows ---------- */

const HISAB_TABLES = [
  schema.daySheets,
  schema.transactions,
  schema.openingClosing,
  schema.grandBalance,
  schema.cashRegister,
  schema.cashRegisterLines,
  schema.noteCounts,
] as const;

async function claimLegacyRows(db: Db, userId: number): Promise<void> {
  for (const table of HISAB_TABLES) {
    await db.update(table).set({ userId }).where(isNull(table.userId));
  }
}

/* ---------- reset email via Resend ---------- */

async function sendResetEmail(
  req: Request,
  email: string,
  token: string,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn(
      "RESEND_API_KEY is not set — password reset email NOT sent. " +
        "Set RESEND_API_KEY (and optionally AUTH_EMAIL_FROM / APP_URL) on Vercel.",
    );
    return;
  }
  const origin =
    process.env.APP_URL?.replace(/\/$/, "") ||
    req.headers.get("origin") ||
    `https://${req.headers.get("host") ?? "agent-cash1.vercel.app"}`;
  const link = `${origin}/?reset=${encodeURIComponent(token)}`;
  const from =
    process.env.AUTH_EMAIL_FROM || "Agent Banking Hisab <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Agent Banking Hisab — পাসওয়ার্ড reset করো",
      text:
        `তোমার Agent Banking Hisab অ্যাকাউন্টের পাসওয়ার্ড reset করতে নিচের লিংকে যাও:\n\n${link}\n\n` +
        "লিংকটা ১ ঘণ্টা পর্যন্ত কাজ করবে এবং একবারই ব্যবহার করা যাবে।\n" +
        "তুমি যদি reset চেয়ে না থাকো, তাহলে এই ইমেইলটা উপেক্ষা করো — তোমার পাসওয়ার্ড বদলাবে না।",
      html:
        `<p>তোমার Agent Banking Hisab অ্যাকাউন্টের পাসওয়ার্ড reset করতে নিচের লিংকে যাও:</p>` +
        `<p><a href="${link}">${link}</a></p>` +
        `<p>লিংকটা ১ ঘণ্টা পর্যন্ত কাজ করবে এবং একবারই ব্যবহার করা যাবে।<br>` +
        `তুমি যদি reset চেয়ে না থাকো, তাহলে এই ইমেইলটা উপেক্ষা করো — তোমার পাসওয়ার্ড বদলাবে না।</p>`,
    }),
  });
  if (!res.ok) {
    console.error("Resend reset email failed:", res.status, await res.text());
  }
}

/* ---------- actions ---------- */

async function signup(db: Db, raw: unknown): Promise<Response> {
  const args = z.object({ email: emailArg, password: passwordArg }).parse(raw);
  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, args.email));
  if (existing) {
    return json(
      { error: "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট আছে। লগইন করো।" },
      409,
    );
  }
  const [{ value: userCount }] = await db
    .select({ value: count() })
    .from(schema.users);
  const [user] = await db
    .insert(schema.users)
    .values({
      email: args.email,
      passwordHash: await hashPassword(args.password),
      createdAt: Date.now(),
    })
    .returning({ id: schema.users.id, email: schema.users.email });
  if (!user) throw new Error("অ্যাকাউন্ট খোলা যায়নি — আবার চেষ্টা করো।");
  // The very first account inherits the pre-auth hisab rows.
  if (userCount === 0) await claimLegacyRows(db, user.id);
  const token = await createSession(db, user.id);
  return json({ result: { user } }, 200, sessionCookie(token));
}

async function login(db: Db, req: Request, raw: unknown): Promise<Response> {
  const args = z.object({ email: emailArg, password: z.string().min(1).max(200) }).parse(raw);
  if (rateLimited(`login:${clientIp(req)}:${args.email}`, 10, 15 * 60 * 1000)) {
    return json(
      { error: "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করো।" },
      429,
    );
  }
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, args.email));
  // Verify against a dummy hash when the account is missing so timing
  // does not reveal which emails are registered.
  const ok = await verifyPassword(
    args.password,
    user?.passwordHash ??
      "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
  );
  if (!user || !ok) {
    return json({ error: "ইমেইল বা পাসওয়ার্ড ঠিক নেই।" }, 401);
  }
  const token = await createSession(db, user.id);
  return json(
    { result: { user: { id: user.id, email: user.email } } },
    200,
    sessionCookie(token),
  );
}

async function forgot(db: Db, req: Request, raw: unknown): Promise<Response> {
  const args = z.object({ email: emailArg }).parse(raw);
  const generic = json({
    result: { message: "ইমেইলটা থাকলে reset link পাঠানো হয়েছে।" },
  });
  if (rateLimited(`forgot:${clientIp(req)}:${args.email}`, 5, 15 * 60 * 1000)) {
    return generic;
  }
  const [user] = await db
    .select({ id: schema.users.id, email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.email, args.email));
  if (user) {
    const token = await createPasswordReset(db, user.id);
    await sendResetEmail(req, user.email, token).catch((err) =>
      console.error("reset email error:", err),
    );
  }
  return generic;
}

async function reset(db: Db, raw: unknown): Promise<Response> {
  const args = z
    .object({ token: z.string().min(1).max(200), password: passwordArg })
    .parse(raw);
  const userId = await redeemPasswordReset(db, args.token);
  if (userId == null) {
    return json(
      { error: "Reset link-টা কাজ করছে না — মেয়াদ শেষ বা আগেই ব্যবহার হয়েছে। নতুন করে চাও।" },
      400,
    );
  }
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(args.password) })
    .where(eq(schema.users.id, userId));
  await destroyAllSessions(db, userId);
  return json({ result: { message: "পাসওয়ার্ড বদলানো হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করো।" } });
}

export async function POST(req: Request): Promise<Response> {
  let payload: { action?: unknown };
  try {
    payload = (await req.json()) as { action?: unknown };
  } catch {
    return json({ error: "খারাপ অনুরোধ — আবার চেষ্টা করো।" }, 400);
  }
  try {
    const db = await getDb();
    switch (payload.action) {
      case "signup":
        return await signup(db, payload);
      case "login":
        return await login(db, req, payload);
      case "logout":
        await destroySession(db, req);
        return json({ result: { ok: true } }, 200, clearSessionCookie());
      case "me": {
        const user = await getSessionUser(db, req);
        return json({ result: { user } });
      }
      case "forgot":
        return await forgot(db, req, payload);
      case "reset":
        return await reset(db, payload);
      default:
        return json({ error: "অজানা অ্যাকশন।" }, 400);
    }
  } catch (err) {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return json({ error: first?.message ?? "তথ্য ঠিক নেই।" }, 400);
    }
    const message = err instanceof Error ? err.message : "কাজটা হয়নি — আবার চেষ্টা করো।";
    console.error(`auth ${String(payload.action)} failed:`, err);
    return json({ error: message }, 500);
  }
}
