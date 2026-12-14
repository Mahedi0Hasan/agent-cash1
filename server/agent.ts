// Bengali voice/text accounting agent. A command (spoken or typed) is
// parsed into ledger operations — by an LLM only when ANTHROPIC_API_KEY or
// OPENAI_API_KEY is set, otherwise by the deterministic Bengali parser in
// ./parser.ts — then applied to the same day-sheet tables the forms use,
// checked deterministically for mistakes, and answered from the stored
// totals (amounts spoken in Bengali number words). The conversation itself
// is session-only (client state).

import { and, asc, eq } from "drizzle-orm";
import * as schema from "./schema.js";
import type { Db } from "./db.js";
import { parseCommand, type AgentOp } from "./parser.js";
import { parseWithLlm } from "./llm.js";
import {
  DENOMINATIONS,
  TX_LABELS,
  daySummary,
  loadDay,
  mistakeChecks,
  bnWords,
  spokenTaka,
  taka,
} from "./hisab.js";
import type { AgentPage, AgentResult } from "../shared/types.js";

export type { AgentPage };

const toPaisa = (takaAmount: number) => Math.round(takaAmount * 100);

export async function runAgentCommand(
  db: Db,
  userId: number,
  date: string,
  page: AgentPage,
  text: string,
): Promise<AgentResult> {
  const before = await loadDay(db, userId, date);
  const parsed = (await parseWithLlm(page, before, text)) ?? parseCommand(text, page);

  const applied: string[] = [];
  const appliedSpoken: string[] = [];
  const problems: string[] = [];
  const say = (display: string, spoken: string) => {
    applied.push(display);
    appliedSpoken.push(spoken);
  };
  const amountOf = (op: AgentOp): number | null =>
    op.amountTaka == null || !Number.isFinite(op.amountTaka) ? null : toPaisa(op.amountTaka);

  for (const op of parsed.ops) {
    const amt = amountOf(op);
    switch (op.op) {
      case "add_transaction": {
        if (amt == null || amt <= 0 || !op.txType) {
          problems.push("লেনদেনের পরিমাণ বা ধরন বোঝা যায়নি।");
          break;
        }
        await db.insert(schema.transactions).values({
          userId,
          date,
          type: op.txType,
          amountPaisa: amt,
          note: (op.note ?? "").trim().slice(0, 200),
        });
        say(
          `${TX_LABELS[op.txType]} ${taka(amt)} যোগ হয়েছে।`,
          `${TX_LABELS[op.txType]} ${spokenTaka(amt)} যোগ হয়েছে।`,
        );
        break;
      }
      case "set_ledger_opening":
      case "set_counted_cash": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(db, userId, date);
        const opening = op.op === "set_ledger_opening" ? amt : day.ledger.openingPaisa;
        const counted = op.op === "set_counted_cash" ? amt : day.ledger.countedCashPaisa;
        await db
          .insert(schema.daySheets)
          .values({ userId, date, openingPaisa: opening, countedCashPaisa: counted, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [schema.daySheets.userId, schema.daySheets.date],
            set: { openingPaisa: opening, countedCashPaisa: counted, updatedAt: new Date() },
          });
        const label = op.op === "set_ledger_opening" ? "Opening Balance" : "গোনা নগদ";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_oc_opening":
      case "set_agent_give":
      case "set_agent_took": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(db, userId, date);
        const values = {
          openingPaisa: op.op === "set_oc_opening" ? amt : day.openingClosing.openingPaisa,
          agentGivePaisa: op.op === "set_agent_give" ? amt : day.openingClosing.agentGivePaisa,
          agentTookPaisa: op.op === "set_agent_took" ? amt : day.openingClosing.agentTookPaisa,
          updatedAt: new Date(),
        };
        await db
          .insert(schema.openingClosing)
          .values({ userId, date, ...values })
          .onConflictDoUpdate({
            target: [schema.openingClosing.userId, schema.openingClosing.date],
            set: values,
          });
        const label =
          op.op === "set_oc_opening"
            ? "Opening Balance"
            : op.op === "set_agent_give"
              ? "Agent give cash"
              : "Agent took cash";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_input_grand":
      case "set_mother":
      case "set_grand_cash_register":
      case "set_office_commission":
      case "lock_grand":
      case "unlock_grand": {
        const day = await loadDay(db, userId, date);
        const gb = day.grandBalance;
        if (op.op === "lock_grand" || op.op === "unlock_grand") {
          const locked = op.op === "lock_grand" ? 1 : 0;
          await db
            .insert(schema.grandBalance)
            .values({ userId, date, locked, updatedAt: new Date() })
            .onConflictDoUpdate({
              target: [schema.grandBalance.userId, schema.grandBalance.date],
              set: { locked, updatedAt: new Date() },
            });
          say(
            locked ? "Input Grand Balance লক করা হয়েছে।" : "Input Grand Balance আনলক করা হয়েছে।",
            locked ? "Input Grand Balance লক করা হয়েছে।" : "Input Grand Balance আনলক করা হয়েছে।",
          );
          break;
        }
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        if (op.op === "set_input_grand" && gb.locked && gb.inputGrandPaisa !== amt) {
          problems.push("Input Grand Balance লক করা আছে — আগে আনলক করতে হবে।");
          break;
        }
        const values = {
          inputGrandPaisa: op.op === "set_input_grand" ? amt : gb.inputGrandPaisa,
          motherPaisa: op.op === "set_mother" ? amt : gb.motherPaisa,
          cashRegisterPaisa: op.op === "set_grand_cash_register" ? amt : gb.cashRegisterPaisa,
          officeCommissionPaisa:
            op.op === "set_office_commission" ? amt : gb.officeCommissionPaisa,
          updatedAt: new Date(),
        };
        await db
          .insert(schema.grandBalance)
          .values({ userId, date, ...values, locked: gb.locked ? 1 : 0 })
          .onConflictDoUpdate({ target: [schema.grandBalance.userId, schema.grandBalance.date], set: values });
        const label =
          op.op === "set_input_grand"
            ? "Input Grand Balance"
            : op.op === "set_mother"
              ? "Mother Balance"
              : op.op === "set_grand_cash_register"
                ? "Cash Register"
                : "Office commission";
        say(`${label} ${taka(amt)} বসানো হয়েছে।`, `${label} ${spokenTaka(amt)} বসানো হয়েছে।`);
        break;
      }
      case "set_input_cash_register": {
        if (amt == null) {
          problems.push("পরিমাণটা বোঝা যায়নি।");
          break;
        }
        await db
          .insert(schema.cashRegister)
          .values({ userId, date, inputPaisa: amt, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [schema.cashRegister.userId, schema.cashRegister.date],
            set: { inputPaisa: amt, updatedAt: new Date() },
          });
        say(
          `Input Cash Register ${taka(amt)} বসানো হয়েছে।`,
          `Input Cash Register ${spokenTaka(amt)} বসানো হয়েছে।`,
        );
        break;
      }
      case "add_cash_line": {
        if (amt == null) {
          problems.push("লাইনের পরিমাণটা বোঝা যায়নি।");
          break;
        }
        const name = (op.name ?? "").trim().slice(0, 100);
        const existing = await db
          .select()
          .from(schema.cashRegisterLines)
          .where(
            and(eq(schema.cashRegisterLines.userId, userId), eq(schema.cashRegisterLines.date, date)),
          )
          .orderBy(asc(schema.cashRegisterLines.sort));
        await db.insert(schema.cashRegisterLines).values({
          userId,
          date,
          name,
          amountPaisa: amt,
          sort: existing.length,
        });
        say(
          `Cash Register-এ ${name || "নাম ছাড়া"} = ${taka(amt)} লাইন যোগ হয়েছে।`,
          `Cash Register-এ ${name || "নাম ছাড়া"} ${spokenTaka(amt)} লাইন যোগ হয়েছে।`,
        );
        break;
      }
      case "remove_cash_line": {
        const name = (op.name ?? "").trim();
        const existing = await db
          .select()
          .from(schema.cashRegisterLines)
          .where(
            and(eq(schema.cashRegisterLines.userId, userId), eq(schema.cashRegisterLines.date, date)),
          );
        const target = name
          ? existing.find((l) => l.name.toLowerCase().includes(name.toLowerCase()))
          : existing[existing.length - 1];
        if (!target) {
          problems.push(name ? `‘${name}’ নামের কোনো লাইন নেই।` : "মুছার মতো লাইন নেই।");
          break;
        }
        await db
          .delete(schema.cashRegisterLines)
          .where(
            and(eq(schema.cashRegisterLines.id, target.id), eq(schema.cashRegisterLines.userId, userId)),
          );
        say(
          `‘${target.name || "নাম ছাড়া"}’ লাইনটা মুছে ফেলা হয়েছে।`,
          `‘${target.name || "নাম ছাড়া"}’ লাইনটা মুছে ফেলা হয়েছে।`,
        );
        break;
      }
      case "clear_cash_lines": {
        await db
          .delete(schema.cashRegisterLines)
          .where(
            and(eq(schema.cashRegisterLines.userId, userId), eq(schema.cashRegisterLines.date, date)),
          );
        say("Cash Register-এর সব লাইন মুছে ফেলা হয়েছে।", "Cash Register-এর সব লাইন মুছে ফেলা হয়েছে।");
        break;
      }
      case "set_note_count":
      case "add_note_count": {
        const denom = op.denomination;
        if (denom == null || !(DENOMINATIONS as readonly number[]).includes(denom) || op.count == null) {
          problems.push("নোটের ধরন বা সংখ্যা বোঝা যায়নি।");
          break;
        }
        const day = await loadDay(db, userId, date);
        const current = day.cashRegister.notes.find((n) => n.denomination === denom)?.count ?? 0;
        const next = op.op === "set_note_count" ? op.count : current + op.count;
        const clamped = Math.max(0, Math.min(1_000_000, next));
        await db
          .insert(schema.noteCounts)
          .values({ userId, date, denomination: denom, count: clamped })
          .onConflictDoUpdate({
            target: [schema.noteCounts.userId, schema.noteCounts.date, schema.noteCounts.denomination],
            set: { count: clamped },
          });
        say(
          `${taka(denom * 100)} নোট ${clamped}টি বসানো হয়েছে।`,
          `${spokenTaka(denom * 100)} নোট ${bnWords(clamped)}টি বসানো হয়েছে।`,
        );
        break;
      }
      case "clear_notes": {
        await db
          .delete(schema.noteCounts)
          .where(and(eq(schema.noteCounts.userId, userId), eq(schema.noteCounts.date, date)));
        say("নোট গণনা মুছে ফেলা হয়েছে।", "নোট গণনা মুছে ফেলা হয়েছে।");
        break;
      }
      case "query":
        break;
      case "unknown":
        problems.push("এটা হিসাবের কমান্ড মনে হচ্ছে না।");
        break;
    }
  }

  const after = await loadDay(db, userId, date);
  const warnings = [...problems, ...mistakeChecks(after)];

  if (applied.length === 0 && parsed.unclear && problems.length === 0) {
    problems.push("কমান্ডটা পরিষ্কার বোঝা যায়নি — পরিমাণসহ আবার বলো।");
    warnings.unshift(problems[0] ?? "");
  }

  const summary = daySummary(after);
  const spokenSummary = summary.replace(/৳(\d{1,3}(?:,\d{2,3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_m, num: string) => {
    const value = Number(num.replace(/,/g, ""));
    return spokenTaka(Math.round(value * 100));
  });
  const spokenWarnings = warnings.map((w) =>
    w.replace(/৳(\d{1,3}(?:,\d{2,3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_m, num: string) =>
      spokenTaka(Math.round(Number(num.replace(/,/g, "")) * 100)),
    ),
  );

  const replyParts = [...applied];
  if (applied.length === 0 && problems.length === 0) replyParts.push(summary);
  else if (applied.length > 0) replyParts.push(summary);
  const reply = replyParts.join(" ");

  const spokenParts = [...appliedSpoken, spokenSummary, ...spokenWarnings];
  const spokenReply = spokenParts.filter(Boolean).join(" ");

  return { reply, spokenReply, warnings, applied };
}

