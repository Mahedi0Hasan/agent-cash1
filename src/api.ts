// Typed API client for the Vercel serverless routes.
// JSON actions go to POST /api/actions; auth to POST /api/auth (session
// cookie); the PDF comes from GET /api/pdf as a blob so the preview,
// share sheet and download all use the same file. A 401 from any route
// throws ApiError with status 401 so the app can return to the login
// screen.

import type { AgentPage, AgentResult, DayData, TxType } from "../shared/types";

export type { AgentPage, AgentResult, DayData, TxType };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as
    | { result?: T; error?: string }
    | null;
  if (!res.ok || !data || data.error) {
    if (res.status === 401 && url === "/api/actions") {
      window.dispatchEvent(new Event("hisab:unauthorized"));
    }
    throw new ApiError(data?.error ?? "কাজটা হয়নি — আবার চেষ্টা করো।", res.status);
  }
  return data.result as T;
}

async function call<T>(action: string, args: unknown): Promise<T> {
  return postJson<T>("/api/actions", { action, args });
}

export interface AuthUser {
  id: number;
  email: string;
}

export const auth = {
  me: () => postJson<{ user: AuthUser | null }>("/api/auth", { action: "me" }),
  signup: (email: string, password: string) =>
    postJson<{ user: AuthUser }>("/api/auth", { action: "signup", email, password }),
  login: (email: string, password: string) =>
    postJson<{ user: AuthUser }>("/api/auth", { action: "login", email, password }),
  logout: () => postJson<{ ok: boolean }>("/api/auth", { action: "logout" }),
  forgot: (email: string) =>
    postJson<{ message: string }>("/api/auth", { action: "forgot", email }),
  reset: (token: string, password: string) =>
    postJson<{ message: string }>("/api/auth", { action: "reset", token, password }),
};

export interface GrandArgs {
  date: string;
  inputGrandPaisa: number | null;
  motherPaisa: number | null;
  cashRegisterPaisa: number | null;
  officeCommissionPaisa: number | null;
}

export const api = {
  getDay: (args: { date: string }) => call<DayData>("getDay", args),

  saveLedger: (args: {
    date: string;
    openingPaisa: number;
    countedCashPaisa: number | null;
  }) => call<{ ok: boolean }>("saveLedger", args),

  addTransaction: (args: {
    date: string;
    type: TxType;
    amountPaisa: number;
    note: string;
  }) => call<{ id: number }>("addTransaction", args),

  deleteTransaction: (args: { id: number }) =>
    call<{ ok: boolean }>("deleteTransaction", args),

  saveOpeningClosing: (args: {
    date: string;
    openingPaisa: number | null;
    agentGivePaisa: number | null;
    agentTookPaisa: number | null;
  }) => call<{ ok: boolean }>("saveOpeningClosing", args),

  saveGrandBalance: (args: GrandArgs) =>
    call<{ ok: boolean }>("saveGrandBalance", args),

  setGrandLock: (args: { date: string; locked: boolean }) =>
    call<{ ok: boolean }>("setGrandLock", args),

  nextToCashRegister: (args: GrandArgs) => call<DayData>("nextToCashRegister", args),

  saveCashRegister: (args: {
    date: string;
    inputPaisa: number | null;
    lines: { name: string; amountPaisa: number }[];
    notes: { denomination: number; count: number }[];
  }) => call<{ ok: boolean }>("saveCashRegister", args),

  agentCommand: (args: { date: string; page: AgentPage; text: string }) =>
    call<AgentResult>("agentCommand", args),

  /** Fetch the day's PDF as a File (for preview, share sheet, download). */
  async generateDayPdf(args: { date: string }): Promise<{ file: File; fileName: string }> {
    const res = await fetch(`/api/pdf?date=${encodeURIComponent(args.date)}`);
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.status === 401) {
        window.dispatchEvent(new Event("hisab:unauthorized"));
      }
      throw new ApiError(data?.error ?? "PDF তৈরি হয়নি — আবার চেষ্টা করো।", res.status);
    }
    const blob = await res.blob();
    const fileName = `hisab-${args.date}.pdf`;
    return { file: new File([blob], fileName, { type: "application/pdf" }), fileName };
  },
};
