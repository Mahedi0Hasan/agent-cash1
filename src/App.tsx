// Agent Cash — Bengali daily cash ledger for Eastern Bank PLC agent
// banking. Four pages (হিসাব / Opening – Closing / Grand Balance / Cash
// Register with নোট গণনা), one date picker for all of them, a Bengali
// voice/text agent on every page, and a server-generated PDF of the day.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LOGIN_BG } from "./login-bg";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
ArrowRight,
CalendarDays,
Check,
ChevronLeft,
ChevronRight,
Download,
Eye,
Lock,
LogOut,
Menu,
X,
Mic,
Plus,
Send,
Share2,
Trash2,
TriangleAlert,
Unlock,
Volume2,
VolumeX,
} from "lucide-react";
import { api, auth, type AuthUser, type DayData } from "./api";
import {
bengaliDate,
formatTaka,
normalizeDigits,
paisaToInput,
parseTakaToPaisa,
shiftDate,
taka,
todayLocal,
} from "./money";

type Day = DayData;
type Page = "hisab" | "openingClosing" | "grandBalance" | "cashRegister";
type TxType = "deposit" | "withdrawal" | "commission" | "expense";

const TABS: { id: Page; label: string }[] = [
  { id: "hisab", label: "হিসাব" },
  { id: "openingClosing", label: "Opening – Closing" },
  { id: "grandBalance", label: "Grand Balance" },
  { id: "cashRegister", label: "Cash Register" },
];

const TX_LABELS: Record<TxType, string> = {
  deposit: "জমা",
  withdrawal: "উত্তোলন",
  commission: "কমিশন",
  expense: "খরচ",
};

const DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

/* ---------- scroll-scrubbed video background ----------
   From the Cast & Render landing prompt, adapted for the ledger: the same
   fixed full-screen video, veil and grain sit behind the app, and page
   scroll scrubs the video frame by frame. The landing panels, chrome and
   blocking preloader are left out — the hisab must open instantly — so the
   video preloads as a blob in the background and fades in when ready.
   The clip is all-intra (every frame a keyframe), so a scrub can land on
   an exact frame instantly; seeking inside a buffered blob is near
   instant while range requests over the network are a slideshow. */

const VIDEO_URL =
  "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/45567745-d826-44a2-a5ce-7ef670944e60.mp4";

function VideoBackground() {
  const clipRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const clip = clipRef.current;
    if (!clip) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let duration = 0;
    let ready = false;
    let progress = 0;
    let seekTo = 0;
    let seekAt = 0;
    let raf = 0;
    let attached = false;
    let objectUrl: string | null = null;

    const readScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress =
        max > 0 ? Math.min(1, Math.max(0, window.pageYOffset / max)) : 0;
      if (duration) seekTo = progress * duration;
    };

    const frame = () => {
      if (ready && duration && !reduced) {
        const gap = seekTo - seekAt;
        if (Math.abs(gap) > 0.0008) {
          // Easing currentTime toward the scroll target (rather than
          // snapping) turns a jumpy scrub into a smooth one.
          seekAt += gap * 0.115;
          if (clip.readyState >= 2 && !clip.seeking) {
            try {
              clip.currentTime = seekAt;
            } catch {
              /* ignore */
            }
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const onMeta = () => {
      duration = clip.duration || 0;
      clip.pause();
      readScroll();
      seekAt = seekTo;
      try {
        clip.currentTime = seekAt;
      } catch {
        /* ignore */
      }
    };
    const onReady = () => {
      ready = true;
      clip.style.opacity = "1";
      readScroll();
      seekAt = seekTo;
    };

    const attach = (src: string) => {
      if (attached) return;
      attached = true;
      clip.addEventListener("loadedmetadata", onMeta);
      clip.addEventListener("loadeddata", onReady);
      clip.addEventListener("canplaythrough", onReady);
      clip.src = src;
      clip.load();
    };

    // Background blob preload; fall back to streaming the URL directly
    // (covers CORS failure, abort, and offline).
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const bail = window.setTimeout(() => {
      if (!attached) {
        controller?.abort();
        attach(VIDEO_URL);
      }
    }, 15000);
    fetch(VIDEO_URL, controller ? { signal: controller.signal } : undefined)
      .then(async (res) => {
        if (!res.ok || !res.body) throw new Error("bad response");
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        for (;;) {
          const r = await reader.read();
          if (r.done) break;
          chunks.push(r.value);
        }
        return new Blob(chunks as BlobPart[], { type: "video/mp4" });
      })
      .then((blob) => {
        window.clearTimeout(bail);
        objectUrl = URL.createObjectURL(blob);
        attach(objectUrl);
      })
      .catch(() => {
        window.clearTimeout(bail);
        attach(VIDEO_URL);
      });

    // iOS will not paint a frame from a video that has never been played,
    // so nudge it once on the first interaction and pause immediately.
    const unlock = () => {
      const p = clip.play();
      if (p && p.then) p.then(() => clip.pause()).catch(() => {});
      else clip.pause();
    };
    const events = ["touchstart", "pointerdown", "wheel", "keydown"] as const;
    events.forEach((ev) =>
      window.addEventListener(ev, unlock, { once: true, passive: true }),
    );

    window.addEventListener("scroll", readScroll, { passive: true });
    window.addEventListener("resize", readScroll);
    readScroll();
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(bail);
      controller?.abort();
      window.removeEventListener("scroll", readScroll);
      window.removeEventListener("resize", readScroll);
      events.forEach((ev) => window.removeEventListener(ev, unlock));
      clip.removeEventListener("loadedmetadata", onMeta);
      clip.removeEventListener("loadeddata", onReady);
      clip.removeEventListener("canplaythrough", onReady);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);

  return (
    <div className="video-stage" aria-hidden="true">
      <video
        ref={clipRef}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        style={{ opacity: 0, transition: "opacity .9s cubic-bezier(.22,.61,.36,1)" }}
      />
      <div className="video-veil" />
      <div className="video-grain" />
    </div>
  );
}

/* ---------- small pieces ---------- */

function MoneyField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  suffix?: ReactNode;
}) {
  const parsed = parseTakaToPaisa(props.value);
  const id = useRef(`mf-${Math.random().toString(36).slice(2, 9)}`).current;
  return (
    <div className="py-2">
      <label htmlFor={id} className="mb-1 flex items-center gap-2 text-sm text-[var(--dim)]">
        <span>{props.label}</span>
        {props.suffix}
      </label>
      <div className="flex items-baseline gap-2">
        <span className="text-lg text-[var(--dim)]">৳</span>
        <input
          id={id}
          aria-label={props.label}
          inputMode="decimal"
          autoComplete="off"
          disabled={props.disabled}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder="0"
          className="tnum w-full min-w-0 border-b border-[var(--border)] bg-transparent py-1 text-xl font-medium outline-none transition-colors focus:border-[var(--accent)] disabled:opacity-50"
        />
      </div>
      {parsed != null && !Number.isNaN(parsed) && props.value.trim() !== "" ? (
        <p className="tnum mt-0.5 text-right text-xs text-[var(--dim)]">= {taka(parsed)}</p>
      ) : null}
      {Number.isNaN(parsed) ? (
        <p className="mt-0.5 text-right text-xs text-[var(--danger)]">সংখ্যা ঠিক করে লেখো</p>
      ) : null}
    </div>
  );
}

function Row(props: {
  label: string;
  paisa: number | null;
  bold?: boolean;
  tone?: "accent" | "danger" | "dim";
  suffix?: string;
  /** Final total: draws the ledger double rule underneath. */
  total?: boolean;
}) {
  const color =
    props.tone === "accent"
      ? "text-[var(--accent)]"
      : props.tone === "danger"
        ? "text-[var(--danger)]"
        : props.tone === "dim"
          ? "text-[var(--dim)]"
          : "";
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-1.5 ${props.total ? "ledger-total" : ""}`}
    >
      <span className={`${props.bold ? "font-medium" : ""} ${color}`}>{props.label}</span>
      <span className={`tnum text-right ${props.bold ? "text-lg font-semibold" : "font-medium"} ${color}`}>
        {props.paisa == null ? "—" : `${taka(props.paisa)}${props.suffix ?? ""}`}
      </span>
    </div>
  );
}

function SaveButton(props: {
  onClick: () => void;
  pending: boolean;
  saved: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.pending}
      className="btn-primary mt-3 w-full"
    >
      {props.saved && !props.pending ? <Check size={16} strokeWidth={1.5} /> : null}
      {props.pending ? "সেভ হচ্ছে…" : props.saved ? "সেভ হয়েছে" : (props.label ?? "সেভ করো")}
    </button>
  );
}

function useSavedFlag(): [boolean, () => void] {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mark = () => {
    setSaved(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 2500);
  };
  return [saved, mark];
}

function invalidAmount(...values: string[]): boolean {
  return values.some((v) => Number.isNaN(parseTakaToPaisa(v)));
}

/* ---------- হিসাব page ---------- */

function HisabPage(props: { date: string; day: Day }) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["day", props.date] });
  const [opening, setOpening] = useState(paisaToInput(props.day.ledger.openingPaisa));
  const [counted, setCounted] = useState(paisaToInput(props.day.ledger.countedCashPaisa));
  const [saved, markSaved] = useSavedFlag();
  const [formError, setFormError] = useState("");

  const [txType, setTxType] = useState<TxType>("deposit");
  const [txAmount, setTxAmount] = useState("");
  const [txNote, setTxNote] = useState("");
  const [txError, setTxError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      api.saveLedger({
        date: props.date,
        openingPaisa: parseTakaToPaisa(opening) ?? 0,
        countedCashPaisa: parseTakaToPaisa(counted),
      }),
    onSuccess: () => {
      markSaved();
      invalidate();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "সেভ হয়নি — আবার চেষ্টা করো।"),
  });

  const addTx = useMutation({
    mutationFn: () =>
      api.addTransaction({
        date: props.date,
        type: txType,
        amountPaisa: parseTakaToPaisa(txAmount) ?? 0,
        note: txNote.trim(),
      }),
    onSuccess: () => {
      setTxAmount("");
      setTxNote("");
      setTxError("");
      invalidate();
    },
    onError: (e) => setTxError(e instanceof Error ? e.message : "যোগ হয়নি — আবার চেষ্টা করো।"),
  });

  const deleteTx = useMutation({
    mutationFn: (id: number) => api.deleteTransaction({ id }),
    onSuccess: invalidate,
  });

  const openingPaisa = parseTakaToPaisa(opening) ?? 0;
  const led = props.day.ledger;
  const closing =
    openingPaisa +
    led.totalDepositPaisa -
    led.totalWithdrawalPaisa +
    led.totalCommissionPaisa -
    led.totalExpensePaisa;
  const countedPaisa = parseTakaToPaisa(counted);
  const countedDiff = countedPaisa == null || Number.isNaN(countedPaisa) ? null : countedPaisa - closing;

  let running = openingPaisa;

  return (
    <div>
      <section className="border-b border-[var(--border)] pb-4">
        <p className="text-sm text-[var(--dim)]">Closing Balance</p>
        <p
          className={`tnum text-4xl font-semibold leading-tight ${
            closing < 0 ? "text-[var(--danger)]" : "text-[var(--accent)]"
          }`}
        >
          {taka(closing)}
        </p>
        {countedDiff != null ? (
          <p className={`mt-1 text-sm font-medium ${countedDiff === 0 ? "text-[var(--accent)]" : "text-[var(--danger)]"}`}>
            {countedDiff === 0
              ? "গোনা নগদ মিলেছে"
              : `গোনা নগদ ${countedDiff > 0 ? "বেশি" : "কম"} ${taka(Math.abs(countedDiff))}`}
          </p>
        ) : null}
      </section>

      <section className="border-b border-[var(--border)] py-2">
        <MoneyField label="Opening Balance" value={opening} onChange={setOpening} />
        <MoneyField label="গোনা নগদ (হাতে গুনে)" value={counted} onChange={setCounted} />
        {formError ? <p className="py-1 text-sm text-[var(--danger)]">{formError}</p> : null}
        <SaveButton
          pending={save.isPending}
          saved={saved}
          onClick={() => {
            if (invalidAmount(opening, counted)) {
              setFormError("সংখ্যা ঠিক করে লেখো।");
              return;
            }
            setFormError("");
            save.mutate();
          }}
        />
      </section>

      <section className="border-b border-[var(--border)] py-4">
        <h2 className="mb-2 text-lg font-medium">লেনদেন যোগ করো</h2>
        <div className="grid grid-cols-4 gap-1 rounded-[var(--radius)] bg-[var(--surface-alt)] p-1" role="tablist" aria-label="লেনদেনের ধরন">
          {(Object.keys(TX_LABELS) as TxType[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={txType === t}
              onClick={() => setTxType(t)}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                txType === t
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-[0_1px_2px_rgb(0_0_0/0.06)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {TX_LABELS[t]}
            </button>
          ))}
        </div>
        <MoneyField label={`${TX_LABELS[txType]}র পরিমাণ`} value={txAmount} onChange={setTxAmount} />
        <label className="mb-1 block text-sm text-[var(--dim)]" htmlFor="tx-note">
          নোট (ঐচ্ছিক)
        </label>
        <input
          maxLength={200}
          id="tx-note"
          aria-label="লেনদেনের নোট"
          value={txNote}
          onChange={(e) => setTxNote(e.target.value)}
          placeholder="কার কাছ থেকে / কেন"
          className="w-full border-b border-[var(--border)] bg-transparent py-1 text-base outline-none focus:border-[var(--accent)]"
        />
        {txError ? <p className="py-1 text-sm text-[var(--danger)]">{txError}</p> : null}
        <button
          type="button"
          disabled={addTx.isPending}
          onClick={() => {
            const amt = parseTakaToPaisa(txAmount);
            if (amt == null || Number.isNaN(amt) || amt <= 0) {
              setTxError("পরিমাণটা ঠিক করে লেখো।");
              return;
            }
            setTxError("");
            addTx.mutate();
          }}
          className="btn-secondary mt-3 w-full"
        >
          <Plus size={16} strokeWidth={1.5} /> {TX_LABELS[txType]} যোগ করো
        </button>
      </section>

      <section className="py-4">
        <h2 className="mb-1 text-lg font-medium">আজকের লেনদেন</h2>
        {led.transactions.length === 0 ? (
          <p className="py-3 text-[var(--dim)]">
            আজ এখনো কোনো লেনদেন নেই। উপরে থেকে যোগ করো, বা ভয়েসে বলো — “জমা দশ হাজার”।
          </p>
        ) : (
          <ul>
            {led.transactions.map((t) => {
              const signed =
                t.type === "deposit" || t.type === "commission" ? t.amountPaisa : -t.amountPaisa;
              running += signed;
              return (
                <li
                  key={t.id}
                  className="flex items-center gap-2 border-b border-[var(--border)] py-2 last:border-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {TX_LABELS[t.type]}
                      {t.note ? <span className="text-[var(--dim)]"> — {t.note}</span> : null}
                    </p>
                    <p className="tnum text-xs text-[var(--dim)]">ব্যালান্স {taka(running)}</p>
                  </div>
                  <span className="tnum font-medium">
                    {signed >= 0 ? "+" : "−"} {formatTaka(Math.abs(signed))}
                  </span>
                  <button
                    type="button"
                    aria-label={`${TX_LABELS[t.type]} ${taka(t.amountPaisa)} মুছে ফেলো`}
                    onClick={() => deleteTx.mutate(t.id)}
                    className="icon-btn h-9 w-9 hover:text-[var(--danger)]"
                  >
                    <Trash2 size={16} strokeWidth={1.5} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 border-t border-[var(--border)] pt-2">
          <Row label="মোট জমা" paisa={led.totalDepositPaisa} />
          <Row label="মোট উত্তোলন" paisa={led.totalWithdrawalPaisa} />
          <Row label="মোট কমিশন" paisa={led.totalCommissionPaisa} />
          <Row label="মোট খরচ" paisa={led.totalExpensePaisa} />
          <Row
            label="Closing Balance"
            paisa={closing}
            bold
            total
            tone={closing < 0 ? "danger" : "accent"}
          />
        </div>
      </section>
    </div>
  );
}

/* ---------- Opening – Closing page ---------- */

function OpeningClosingPage(props: { date: string; day: Day }) {
  const queryClient = useQueryClient();
  const oc = props.day.openingClosing;
  const [opening, setOpening] = useState(paisaToInput(oc.openingPaisa));
  const [give, setGive] = useState(paisaToInput(oc.agentGivePaisa));
  const [took, setTook] = useState(paisaToInput(oc.agentTookPaisa));
  const [saved, markSaved] = useSavedFlag();
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      api.saveOpeningClosing({
        date: props.date,
        openingPaisa: parseTakaToPaisa(opening),
        agentGivePaisa: parseTakaToPaisa(give),
        agentTookPaisa: parseTakaToPaisa(took),
      }),
    onSuccess: () => {
      markSaved();
      queryClient.invalidateQueries({ queryKey: ["day", props.date] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "সেভ হয়নি — আবার চেষ্টা করো।"),
  });

  const o = parseTakaToPaisa(opening);
  const g = parseTakaToPaisa(give);
  const t = parseTakaToPaisa(took);
  const closing =
    o != null && g != null && t != null && !invalidAmount(opening, give, took)
      ? o + g - t
      : null;

  return (
    <div>
      <h2 className="text-lg font-medium">Opening – Closing Balance</h2>
      <p className="text-sm text-[var(--dim)]">
        Closing Balance = Opening Balance + Agent give cash − Agent took cash
      </p>
      <div className="mt-2">
        <MoneyField label="Opening Balance" value={opening} onChange={setOpening} />
        <MoneyField label="Agent give cash (+)" value={give} onChange={setGive} />
        <MoneyField label="Agent took cash (−)" value={took} onChange={setTook} />
      </div>
      <div className="mt-2 border-t border-[var(--border)] pt-3">
        <p className="text-sm text-[var(--dim)]">Closing Balance</p>
        <p
          className={`tnum text-4xl font-semibold leading-tight ${
            closing != null && closing < 0 ? "text-[var(--danger)]" : "text-[var(--accent)]"
          }`}
        >
          {closing == null ? "—" : taka(closing)}
        </p>
        {closing == null ? (
          <p className="mt-1 text-sm text-[var(--dim)]">তিনটা ঘরই পূরণ করলে Closing নিজে নিজে হিসাব হবে।</p>
        ) : null}
        {closing != null && closing < 0 ? (
          <p className="mt-1 text-sm font-medium text-[var(--danger)]">
            Closing ঋণাত্মক — Agent took cash বেশি হয়ে গেছে।
          </p>
        ) : null}
      </div>
      {error ? <p className="py-1 text-sm text-[var(--danger)]">{error}</p> : null}
      <SaveButton
        pending={save.isPending}
        saved={saved}
        onClick={() => {
          if (invalidAmount(opening, give, took)) {
            setError("সংখ্যা ঠিক করে লেখো।");
            return;
          }
          setError("");
          save.mutate();
        }}
      />
    </div>
  );
}

/* ---------- Grand Balance page ---------- */

function GrandBalancePage(props: {
  date: string;
  day: Day;
  onNext: () => void;
}) {
  const queryClient = useQueryClient();
  const gb = props.day.grandBalance;
  const [inputGrand, setInputGrand] = useState(paisaToInput(gb.inputGrandPaisa));
  const [mother, setMother] = useState(paisaToInput(gb.motherPaisa));
  const [cashReg, setCashReg] = useState(paisaToInput(gb.cashRegisterPaisa));
  const [commission, setCommission] = useState(paisaToInput(gb.officeCommissionPaisa));
  const [locked, setLocked] = useState(gb.locked);
  const [saved, markSaved] = useSavedFlag();
  const [error, setError] = useState("");

  const payload = () => ({
    date: props.date,
    inputGrandPaisa: parseTakaToPaisa(inputGrand),
    motherPaisa: parseTakaToPaisa(mother),
    cashRegisterPaisa: parseTakaToPaisa(cashReg),
    officeCommissionPaisa: parseTakaToPaisa(commission),
  });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["day", props.date] });

  const save = useMutation({
    mutationFn: () => api.saveGrandBalance(payload()),
    onSuccess: () => {
      markSaved();
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "সেভ হয়নি — আবার চেষ্টা করো।"),
  });

  const toggleLock = useMutation({
    mutationFn: async () => {
      // Save the form first so the lock guards the figure on screen.
      await api.saveGrandBalance(payload());
      return api.setGrandLock({ date: props.date, locked: !locked });
    },
    onSuccess: () => {
      setLocked(!locked);
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "লক বদলানো যায়নি — আবার চেষ্টা করো।"),
  });

  const next = useMutation({
    mutationFn: () => api.nextToCashRegister(payload()),
    onSuccess: () => {
      invalidate();
      props.onNext();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "সেভ হয়নি — আবার চেষ্টা করো।"),
  });

  const valid = !invalidAmount(inputGrand, mother, cashReg, commission);
  const ig = parseTakaToPaisa(inputGrand);
  const mo = parseTakaToPaisa(mother);
  const cr = parseTakaToPaisa(cashReg);
  const oc = parseTakaToPaisa(commission);
  const balance = valid && mo != null && cr != null ? mo + cr : null;
  const totalBalance = balance != null && oc != null ? balance - oc : null;
  const difference = totalBalance != null && ig != null ? ig - totalBalance : null;

  const guard = (fn: () => void) => () => {
    if (!valid) {
      setError("সংখ্যা ঠিক করে লেখো।");
      return;
    }
    setError("");
    fn();
  };

  return (
    <div>
      <h2 className="text-lg font-medium">Grand Balance মেলানো</h2>
      <MoneyField
        label="Input Grand Balance"
        value={inputGrand}
        onChange={setInputGrand}
        disabled={locked}
        suffix={
          <button
            type="button"
            onClick={guard(() => toggleLock.mutate())}
            disabled={toggleLock.isPending}
            aria-label={locked ? "Input Grand Balance আনলক করো" : "Input Grand Balance লক করো"}
            className={`ml-auto flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
              locked
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "bg-[var(--surface-alt)] text-[var(--dim)]"
            }`}
          >
            {locked ? <Lock size={16} strokeWidth={1.5} /> : <Unlock size={16} strokeWidth={1.5} />}
            {locked ? "লক করা — আনলক করো" : "লক করো"}
          </button>
        }
      />
      <MoneyField label="Mother Balance" value={mother} onChange={setMother} />
      <MoneyField label="Cash Register (+)" value={cashReg} onChange={setCashReg} />
      <div className="border-t border-[var(--border)]">
        <Row label="Balance" paisa={balance} bold />
      </div>
      <MoneyField label="Office commission (−)" value={commission} onChange={setCommission} />
      <div className="border-t border-[var(--border)]">
        <Row label="Total Balance" paisa={totalBalance} bold />
        <Row
          label="Difference Grand Balance"
          paisa={difference}
          bold
          total
          tone={difference == null ? undefined : difference === 0 ? "accent" : "danger"}
          suffix={difference === 0 ? " — মিলেছে" : ""}
        />
        {difference != null && difference !== 0 ? (
          <p className="pb-1 text-sm font-medium text-[var(--danger)]">
            মিলেনি — পার্থক্য {taka(difference)}।
          </p>
        ) : null}
      </div>
      {error ? <p className="py-1 text-sm text-[var(--danger)]">{error}</p> : null}
      <SaveButton pending={save.isPending} saved={saved} onClick={guard(() => save.mutate())} />
      <button
        type="button"
        disabled={next.isPending}
        onClick={guard(() => next.mutate())}
        className="btn-secondary mt-2 w-full"
      >
        {next.isPending ? "সেভ হচ্ছে…" : "Next — Cash Register-এ যাও"}
        <ArrowRight size={16} strokeWidth={1.5} />
      </button>
      <p className="mt-2 text-sm text-[var(--dim)]">
        Next চাপলে Cash Register-এর টাকাটা পরের পেজের Input Cash Register-এ বসে যাবে।
      </p>
    </div>
  );
}

/* ---------- Cash Register page ---------- */

interface LineDraft {
  name: string;
  amount: string;
}

function CashRegisterPage(props: { date: string; day: Day }) {
  const queryClient = useQueryClient();
  const cr = props.day.cashRegister;
  const [input, setInput] = useState(paisaToInput(cr.inputPaisa));
  const [lines, setLines] = useState<LineDraft[]>(
    cr.lines.map((l) => ({ name: l.name, amount: paisaToInput(l.amountPaisa) })),
  );
  const [counts, setCounts] = useState<Record<number, string>>(() => {
    const out: Record<number, string> = {};
    for (const n of cr.notes) out[n.denomination] = n.count ? String(n.count) : "";
    return out;
  });
  const [notesCollapsed, setNotesCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("hisab-notes-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [saved, markSaved] = useSavedFlag();
  const [error, setError] = useState("");

  const toggleNotes = () => {
    const next = !notesCollapsed;
    setNotesCollapsed(next);
    try {
      localStorage.setItem("hisab-notes-collapsed", next ? "1" : "0");
    } catch {
      /* device storage unavailable */
    }
  };

  const save = useMutation({
    mutationFn: () =>
      api.saveCashRegister({
        date: props.date,
        inputPaisa: parseTakaToPaisa(input),
        lines: lines
          .filter((l) => l.name.trim() !== "" || l.amount.trim() !== "")
          .map((l) => ({
            name: l.name.trim(),
            amountPaisa: parseTakaToPaisa(l.amount) ?? 0,
          })),
        notes: DENOMINATIONS.map((d) => ({
          denomination: d,
          count: Math.max(0, Math.floor(Number(normalizeDigits(counts[d] ?? "")) || 0)),
        })),
      }),
    onSuccess: () => {
      markSaved();
      queryClient.invalidateQueries({ queryKey: ["day", props.date] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "সেভ হয়নি — আবার চেষ্টা করো।"),
  });

  const inputPaisa = parseTakaToPaisa(input);
  const linesTotal = lines.reduce((a, l) => a + (parseTakaToPaisa(l.amount) ?? 0), 0);
  const cash = inputPaisa != null && !Number.isNaN(inputPaisa) ? inputPaisa - linesTotal : null;
  const notesTotal = DENOMINATIONS.reduce((a, d) => {
    const c = Math.max(0, Math.floor(Number(normalizeDigits(counts[d] ?? "")) || 0));
    return a + d * c * 100;
  }, 0);
  const hasNotes = DENOMINATIONS.some(
    (d) => (Number(normalizeDigits(counts[d] ?? "")) || 0) > 0,
  );
  const notesDiff = hasNotes && cash != null ? notesTotal - cash : null;

  const doSave = () => {
    if (invalidAmount(input, ...lines.map((l) => l.amount))) {
      setError("সংখ্যা ঠিক করে লেখো।");
      return;
    }
    setError("");
    save.mutate();
  };

  return (
    <div>
      <h2 className="text-lg font-medium">Cash Register</h2>
      <MoneyField label="Input Cash Register" value={input} onChange={setInput} />

      <div className="mt-1">
        {lines.map((line, i) => (
          <div key={i} className="flex items-end gap-2 border-b border-[var(--border)] py-2">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-xs text-[var(--dim)]" htmlFor={`line-name-${i}`}>
                নাম
              </label>
              <input
                id={`line-name-${i}`}
                aria-label={`লাইন ${i + 1}-এর নাম`}
                value={line.name}
                onChange={(e) =>
                  setLines(lines.map((l, j) => (j === i ? { ...l, name: e.target.value } : l)))
                }
                placeholder="নাম"
                className="w-full border-b border-[var(--border)] bg-transparent py-1 text-base outline-none focus:border-[var(--accent)]"
              />
            </div>
            <span className="pb-2 text-[var(--dim)]">=</span>
            <div className="w-32 shrink-0">
              <label className="mb-1 block text-xs text-[var(--dim)]" htmlFor={`line-amt-${i}`}>
                টাকা (−)
              </label>
              <input
                id={`line-amt-${i}`}
                aria-label={`${line.name || `লাইন ${i + 1}`}-এর টাকা`}
                inputMode="decimal"
                autoComplete="off"
                value={line.amount}
                onChange={(e) =>
                  setLines(lines.map((l, j) => (j === i ? { ...l, amount: e.target.value } : l)))
                }
                placeholder="0"
                className="tnum w-full border-b border-[var(--border)] bg-transparent py-1 text-right text-lg font-medium outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              aria-label={`${line.name || `লাইন ${i + 1}`} মুছে ফেলো`}
              onClick={() => setLines(lines.filter((_, j) => j !== i))}
              className="icon-btn h-9 w-9 shrink-0 hover:text-[var(--danger)]"
            >
              <Trash2 size={16} strokeWidth={1.5} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setLines([...lines, { name: "", amount: "" }])}
          className="mt-3 flex items-center gap-1.5 rounded-[10px] border border-dashed border-[var(--border)] px-4 py-2 font-medium text-[var(--dim)] transition-colors hover:text-[var(--text)]"
        >
          <Plus size={16} strokeWidth={1.5} /> ADD
        </button>
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <p className="text-sm text-[var(--dim)]">CASH</p>
        <p
          className={`tnum text-4xl font-semibold leading-tight ${
            cash != null && cash < 0 ? "text-[var(--danger)]" : "text-[var(--accent)]"
          }`}
        >
          {cash == null ? "—" : taka(cash)}
        </p>
        {cash != null && cash < 0 ? (
          <p className="mt-1 text-sm font-medium text-[var(--danger)]">
            CASH ঋণাত্মক — লাইনগুলোর যোগ Input-এর চেয়ে বেশি।
          </p>
        ) : null}
      </div>

      {/* নোট গণনা — the only collapsible section */}
      <section className="mt-6 border-t border-[var(--border)] pt-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-medium">নোট গণনা</h3>
          <span className="tnum font-medium">{taka(notesTotal)}</span>
          <button
            type="button"
            onClick={toggleNotes}
            aria-expanded={!notesCollapsed}
            className="btn-quiet text-sm"
          >
            {notesCollapsed ? "খুলো" : "ছোট করো"}
          </button>
        </div>
        <div className={notesCollapsed ? "hidden" : ""}>
          <div className="mt-2">
            {DENOMINATIONS.map((d) => {
              const c = Math.max(0, Math.floor(Number(normalizeDigits(counts[d] ?? "")) || 0));
              return (
                <div
                  key={d}
                  className="flex items-center gap-2 border-b border-[var(--border)] py-1.5 last:border-0"
                >
                  <span className="tnum w-24 shrink-0 font-medium">৳{formatTaka(d * 100)}</span>
                  <span className="text-[var(--dim)]">×</span>
                  <input
                    aria-label={`${d} টাকার নোট কয়টা`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={counts[d] ?? ""}
                    onChange={(e) => setCounts({ ...counts, [d]: e.target.value })}
                    placeholder="0"
                    className="tnum w-20 border-b border-[var(--border)] bg-transparent py-1 text-center text-lg font-medium outline-none focus:border-[var(--accent)]"
                  />
                  <span className="text-sm text-[var(--dim)]">টি</span>
                  <span className="tnum ml-auto font-medium">
                    {c > 0 ? taka(d * c * 100) : "—"}
                  </span>
                </div>
              );
            })}
          </div>
          <Row label="মোট নোটের টাকা" paisa={notesTotal} bold total />
          {notesDiff != null ? (
            <p
              className={`pb-1 text-sm font-medium ${
                notesDiff === 0 ? "text-[var(--accent)]" : "text-[var(--danger)]"
              }`}
            >
              {notesDiff === 0
                ? "নোট গণনা CASH-এর সাথে মিলেছে"
                : `CASH-এর চেয়ে ${notesDiff > 0 ? "বেশি" : "কম"} ${taka(Math.abs(notesDiff))}`}
            </p>
          ) : null}
        </div>
      </section>

      {error ? <p className="py-1 text-sm text-[var(--danger)]">{error}</p> : null}
      <SaveButton pending={save.isPending} saved={saved} onClick={doSave} />
    </div>
  );
}

/* ---------- voice/text agent (every page) ---------- */

interface ChatMessage {
  role: "user" | "agent";
  text: string;
  warnings?: string[];
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
interface SpeechResultEventLike {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

function getRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

function speakBengali(text: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "bn-BD";
    const voice = synth
      .getVoices()
      .find((v) => v.lang.toLowerCase().startsWith("bn"));
    if (voice) utter.voice = voice;
    utter.rate = 0.95;
    synth.speak(utter);
  } catch {
    /* speech unavailable */
  }
}

const PAGE_HINTS: Record<Page, string> = {
  hisab: "বলো বা লেখো: “জমা দশ হাজার”, “উত্তোলন পাঁচ হাজার”",
  openingClosing: "বলো বা লেখো: “Agent give cash পঞ্চাশ হাজার”",
  grandBalance: "বলো বা লেখো: “Mother Balance এক লাখ”, “লক করো”",
  cashRegister: "বলো বা লেখো: “এক হাজার টাকার নোট ত্রিশটা”",
};

function AgentPanel(props: { date: string; page: Page; onApplied: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceSupported] = useState(() => typeof window !== "undefined" && getRecognition() != null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const send = useMutation({
    mutationFn: (text: string) =>
      api.agentCommand({ date: props.date, page: props.page, text }),
    onSuccess: (res) => {
      setMessages((m) => [
        ...m,
        { role: "agent", text: res.reply, warnings: res.warnings },
      ]);
      if (res.applied.length > 0) props.onApplied();
      if (!muted) speakBengali(res.spokenReply);
    },
    onError: () => {
      setMessages((m) => [
        ...m,
        { role: "agent", text: "দুঃখিত, এখন কাজটা হলো না। আবার চেষ্টা করো।" },
      ]);
    },
  });

  const submit = (raw: string) => {
    const text = raw.trim();
    if (!text || send.isPending) return;
    setMessages((m) => [...m, { role: "user", text }]);
    setDraft("");
    send.mutate(text);
  };

  const toggleListen = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = getRecognition();
    if (!rec) return;
    recognitionRef.current = rec;
    rec.lang = "bn-BD";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let interim = "";
      let final = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r) continue;
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      setDraft(final || interim);
      if (final.trim()) {
        setListening(false);
        submit(final);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  return (
    <section
      aria-label="ভয়েস এজেন্ট"
      className="mb-4 rounded-[var(--radius)] bg-[var(--surface-alt)] p-4"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-medium">ভয়েস এজেন্ট</h2>
        <button
          type="button"
          onClick={() => {
            setMuted(!muted);
            if (!muted) window.speechSynthesis?.cancel();
          }}
          aria-label={muted ? "ভয়েস চালু করো" : "ভয়েস বন্ধ করো"}
          className="btn-quiet bg-[var(--surface)] text-xs"
        >
          {muted ? <VolumeX size={16} strokeWidth={1.5} /> : <Volume2 size={16} strokeWidth={1.5} />}
          {muted ? "শব্দ বন্ধ" : "শব্দ চালু"}
        </button>
      </div>

      {messages.length > 0 ? (
        <div ref={listRef} className="mb-2 max-h-56 space-y-2 overflow-y-auto pr-1">
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "text-right" : ""}>
              <div
                className={`inline-block max-w-[92%] rounded-xl px-3 py-2 text-left text-[15px] leading-snug ${
                  m.role === "user"
                    ? "bg-[var(--ink)] text-[var(--on-ink)]"
                    : "border border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                {m.text}
                {m.warnings && m.warnings.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {m.warnings.map((w, j) => (
                      <li key={j} className="flex items-start gap-1.5 font-medium text-[var(--danger)]">
                        <TriangleAlert size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          ))}
          {send.isPending ? (
            <p className="text-sm text-[var(--dim)]">হিসাব করছি…</p>
          ) : null}
        </div>
      ) : (
        <p className="mb-2 text-sm text-[var(--dim)]">{PAGE_HINTS[props.page]}</p>
      )}

      <div className="flex items-center gap-2">
        {voiceSupported ? (
          <button
            type="button"
            onClick={toggleListen}
            aria-label={listening ? "শোনা বন্ধ করো" : "ভয়েসে বলো"}
            aria-pressed={listening}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
              listening
                ? "animate-pulse bg-[var(--danger)] text-white"
                : "bg-[var(--ink)] text-[var(--on-ink)]"
            }`}
          >
            <Mic size={18} strokeWidth={1.5} />
          </button>
        ) : null}
        <input
          maxLength={1000}
          aria-label="এজেন্টকে লিখে বলো"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit(draft);
          }}
          placeholder={listening ? "শুনছি… বলো" : PAGE_HINTS[props.page]}
          className="min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base outline-none transition-colors focus:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => submit(draft)}
          disabled={send.isPending || draft.trim() === ""}
          aria-label="পাঠাও"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ink)] text-[var(--on-ink)] transition-opacity disabled:opacity-50"
        >
          <Send size={16} strokeWidth={1.5} />
        </button>
      </div>
      {!voiceSupported ? (
        <p className="mt-2 text-xs text-[var(--dim)]">
          এই ব্রাউজারে ভয়েস শোনা যায় না — লিখে পাঠাও, উত্তর লেখায় আসবে।
        </p>
      ) : null}
    </section>
  );
}

/* ---------- PDF bar ---------- */

function dayAsText(day: Day): string {
  const lines: string[] = [
    `Agent Cash — ${bengaliDate(day.date)} (${day.date})`,
    `Opening Balance: ${taka(day.ledger.openingPaisa)}`,
    `মোট জমা: ${taka(day.ledger.totalDepositPaisa)} | মোট উত্তোলন: ${taka(day.ledger.totalWithdrawalPaisa)} | মোট কমিশন: ${taka(day.ledger.totalCommissionPaisa)} | মোট খরচ: ${taka(day.ledger.totalExpensePaisa)}`,
    `Closing Balance: ${taka(day.ledger.closingPaisa)}`,
  ];
  if (day.openingClosing.closingPaisa != null) {
    lines.push(`Opening – Closing: ${taka(day.openingClosing.closingPaisa)}`);
  }
  if (day.grandBalance.differencePaisa != null) {
    lines.push(
      `Difference Grand Balance: ${taka(day.grandBalance.differencePaisa)}${day.grandBalance.differencePaisa === 0 ? " (মিলেছে)" : ""}`,
    );
  }
  if (day.cashRegister.cashPaisa != null) {
    lines.push(`Cash Register CASH: ${taka(day.cashRegister.cashPaisa)}`);
  }
  if (day.cashRegister.hasNotes) {
    lines.push(`নোট মোট: ${taka(day.cashRegister.notesTotalPaisa)}`);
  }
  return lines.join("\n");
}

function PdfBar(props: { date: string; day: Day | undefined }) {
  const [pdf, setPdf] = useState<{ url: string; fileName: string; file: File } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [message, setMessage] = useState("");

  // A new date means the ready PDF is stale.
  useEffect(() => {
    setPdf((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setShowPreview(false);
    setMessage("");
  }, [props.date]);

  const generate = useMutation({
    mutationFn: () => api.generateDayPdf({ date: props.date }),
    onSuccess: (res) => {
      setPdf((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url: URL.createObjectURL(res.file), fileName: res.fileName, file: res.file };
      });
      setMessage("PDF তৈরি — নিচের লিংকে চাপ দিয়ে খুলো/সেভ করো, বা এখানেই দেখো।");
    },
    onError: () => setMessage("PDF তৈরি হয়নি — আবার চেষ্টা করো।"),
  });

  const share = async () => {
    const nav = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
    };
    if (pdf && nav.canShare?.({ files: [pdf.file] })) {
      try {
        await nav.share({ files: [pdf.file], title: pdf.fileName });
        setMessage("শেয়ার করা হয়েছে।");
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          setMessage("শেয়ার বাতিল করা হয়েছে — PDF সেভ হয়নি।");
          return;
        }
      }
    }
    if (!pdf) {
      generate.mutate();
      setMessage("PDF তৈরি হচ্ছে — তৈরি হলে আবার ‘PDF শেয়ার করো’ চাপ দাও।");
      return;
    }
    // File sharing unavailable: share the hisab as text, else copy it.
    const text = props.day ? dayAsText(props.day) : "";
    if (nav.share) {
      try {
        await nav.share({ title: "Agent Cash", text });
        setMessage("হিসাবটা লেখা হিসেবে শেয়ার করা হয়েছে।");
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          setMessage("শেয়ার বাতিল করা হয়েছে।");
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setMessage("হিসাবটা কপি করা হয়েছে — WhatsApp-এ পেস্ট করে পাঠাতে পারো।");
    } catch {
      setMessage("শেয়ার করা যায়নি — নিচের লিংক থেকে PDF খুলো/সেভ করো।");
    }
  };

  return (
    <div className="mb-3">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          className="btn-primary flex-1 px-3"
        >
          <Download size={16} strokeWidth={1.5} />
          {generate.isPending ? "PDF তৈরি হচ্ছে…" : "PDF ডাউনলোড"}
        </button>
        <button
          type="button"
          onClick={share}
          className="btn-secondary flex-1 px-3"
        >
          <Share2 size={16} strokeWidth={1.5} /> PDF শেয়ার করো
        </button>
      </div>
      {message ? <p className="mt-2 text-sm text-[var(--dim)]">{message}</p> : null}
      {pdf ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <a
            href={pdf.url}
            download={pdf.fileName}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
          >
            PDF খুলো / সেভ করো
          </a>
          <button
            type="button"
            onClick={() => setShowPreview(!showPreview)}
            aria-expanded={showPreview}
            className="btn-quiet px-4 py-2"
          >
            <Eye size={16} strokeWidth={1.5} /> {showPreview ? "প্রিভিউ বন্ধ করো" : "PDF এখানেই দেখো"}
          </button>
        </div>
      ) : null}
      {pdf && showPreview ? (
        <div className="mt-3 overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
          <iframe
            src={pdf.url}
            title={`${props.date} তারিখের হিসাবের PDF`}
            className="h-[70vh] w-full bg-white"
          />
        </div>
      ) : null}
    </div>
  );
}


/* ---------- auth screens (login / signup / forgot / reset) ----------
   Shown over the same video background when there is no session. The
   reset mode is entered from the ?reset=token email link. */

type AuthMode = "login" | "signup" | "forgot" | "reset";


function AuthBackground() {
  const stageRef = useRef<HTMLDivElement>(null);
  const parRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let tx = 0, ty = 0, cx = 0, cy = 0;
    let lastSpark = 0;
    const GLYPHS = ["\u2726", "\u2727", "\u2736", "\u00b7"];
    const onMove = (e: PointerEvent) => {
      tx = e.clientX / window.innerWidth - 0.5;
      ty = e.clientY / window.innerHeight - 0.5;
      const glow = glowRef.current;
      if (glow) {
        glow.style.left = `${e.clientX}px`;
        glow.style.top = `${e.clientY}px`;
        glow.style.opacity = "1";
      }
      const now = performance.now();
      if (now - lastSpark > 55) {
        lastSpark = now;
        const sp = document.createElement("span");
        sp.className = "auth-spark";
        sp.textContent = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        sp.style.left = `${e.clientX + (Math.random() * 26 - 13)}px`;
        sp.style.top = `${e.clientY + (Math.random() * 18 - 9)}px`;
        sp.style.fontSize = `${10 + Math.random() * 14}px`;
        stage.appendChild(sp);
        window.setTimeout(() => sp.remove(), 950);
      }
    };
    const tick = () => {
      cx += (tx - cx) * 0.06;
      cy += (ty - cy) * 0.06;
      if (parRef.current) {
        parRef.current.style.transform = `translate(${(-cx * 26).toFixed(1)}px, ${(-cy * 18).toFixed(1)}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div className="auth-stage" aria-hidden="true" ref={stageRef}>
      <div className="auth-parallax" ref={parRef}>
        <img src={LOGIN_BG} alt="" />
      </div>
      <div className="auth-glow" ref={glowRef} />
      <div className="auth-marquee">
        <span className="auth-marquee-track">
          {"AGENT CASH \u2022 ".repeat(4)}
        </span>
      </div>
      <div className="video-grain" />
    </div>
  );
}


function AnimatedText(props: { text: string; className?: string; delay?: number }) {
  return (
    <span className={props.className} aria-label={props.text}>
      {props.text.split("").map((ch, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="auth-letter"
          style={{ animationDelay: `${(props.delay ?? 0) + i * 45}ms` }}
        >
          {ch === " " ? "\u00a0" : ch}
        </span>
      ))}
    </span>
  );
}


function EyeToggle(props: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onToggle}
      aria-label={props.shown ? "পাসওয়ার্ড লুকাও" : "পাসওয়ার্ড দেখো"}
      title={props.shown ? "পাসওয়ার্ড লুকাও" : "পাসওয়ার্ড দেখো"}
      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[var(--dim)] transition hover:text-[var(--text)]"
    >
      {props.shown ? (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
      )}
    </button>
  );
}

function AuthScreen(props: {
  initialMode: AuthMode;
  resetToken: string | null;
  notice: string;
  onAuthed: (user: AuthUser) => void;
}) {
  const [mode, setMode] = useState<AuthMode>(props.initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(props.notice);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (m: AuthMode) => {
    setMode(m);
    setError("");
    setNotice("");
    setPassword("");
    setConfirm("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if ((mode === "signup" || mode === "reset") && password !== confirm) {
      setError("দুইবারের পাসওয়ার্ড মিলেনি।");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        const { user } = await auth.login(email.trim(), password);
        props.onAuthed(user);
      } else if (mode === "signup") {
        const { user } = await auth.signup(email.trim(), password);
        props.onAuthed(user);
      } else if (mode === "forgot") {
        const { message } = await auth.forgot(email.trim());
        setNotice(message);
      } else if (mode === "reset" && props.resetToken) {
        const { message } = await auth.reset(props.resetToken, password);
        // Strip the token from the URL so it is not reused or shared.
        window.history.replaceState(null, "", window.location.pathname);
        switchMode("login");
        setNotice(message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "কাজটা হয়নি — আবার চেষ্টা করো।");
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === "login"
      ? "লগইন করো"
      : mode === "signup"
        ? "অ্যাকাউন্ট খোলো"
        : mode === "forgot"
          ? "পাসওয়ার্ড ভুলে গেছো?"
          : "নতুন পাসওয়ার্ড বসাও";
  const submitLabel =
    mode === "login"
      ? "লগইন"
      : mode === "signup"
        ? "অ্যাকাউন্ট খোলো"
        : mode === "forgot"
          ? "Reset link পাঠাও"
          : "পাসওয়ার্ড বদলাও";

  const inputCls =
    "w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base outline-none transition-colors focus:border-[var(--accent)]";

  return (
    <main
      className="relative z-10 mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-4 py-10"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="auth-card rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <h1 className="text-center text-2xl font-semibold"><AnimatedText text="Agent Cash" /></h1>
        <h2 key={mode} className="auth-line mt-5 text-lg font-medium" style={{ animationDelay: "150ms" }}>{title}</h2>

        {notice ? (
          <p className="mt-3 rounded-[10px] bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p className="mt-3 rounded-[10px] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        <form onSubmit={submit} className="auth-line mt-4 space-y-3" style={{ animationDelay: "800ms" }}>
          {mode !== "reset" ? (
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-sm text-[var(--dim)]">
                ইমেইল
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputCls}
                placeholder="tomar@email.com"
              />
            </div>
          ) : null}
          {mode !== "forgot" ? (
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-sm text-[var(--dim)]">
                {mode === "reset" ? "নতুন পাসওয়ার্ড" : "পাসওয়ার্ড"}
              </label>
              <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "login" ? undefined : 8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputCls} pr-11`}
                placeholder={mode === "login" ? "" : "কমপক্ষে ৮ অক্ষর"}
              />
              <EyeToggle shown={showPassword} onToggle={() => setShowPassword((v) => !v)} />
              </div>
            </div>
          ) : null}
          {mode === "signup" || mode === "reset" ? (
            <div>
              <label htmlFor="auth-confirm" className="mb-1 block text-sm text-[var(--dim)]">
                পাসওয়ার্ড আবার লেখো
              </label>
              <div className="relative">
              <input
                id="auth-confirm"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={`${inputCls} pr-11`}
              />
              <EyeToggle shown={showPassword} onToggle={() => setShowPassword((v) => !v)} />
              </div>
            </div>
          ) : null}
          <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
            {busy ? "একটু অপেক্ষা করো…" : submitLabel}
          </button>
        </form>

        <div className="auth-line mt-4 space-y-1 text-center text-sm" style={{ animationDelay: "950ms" }}>
          {mode === "login" ? (
            <>
              <p>
                অ্যাকাউন্ট নেই?{" "}
                <button type="button" className="font-medium text-[var(--accent)]" onClick={() => switchMode("signup")}>
                  অ্যাকাউন্ট খোলো
                </button>
              </p>
              <p>
                <button type="button" className="text-[var(--dim)]" onClick={() => switchMode("forgot")}>
                  পাসওয়ার্ড ভুলে গেছো?
                </button>
              </p>
            </>
          ) : (
            <p>
              <button type="button" className="font-medium text-[var(--accent)]" onClick={() => switchMode("login")}>
                লগইনে ফিরো
              </button>
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

/* ---------- app shell ---------- */

export function App() {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayLocal());
  const [page, setPage] = useState<Page>("hisab");
  const [menuOpen, setMenuOpen] = useState(false);
  const [syncNonce, setSyncNonce] = useState(0);
  const [resetToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("reset"),
  );

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: () => auth.me(),
    retry: false,
  });
  const user = meQuery.data?.user ?? null;

  // A 401 from the hisab API (session expired / logged out elsewhere)
  // drops straight back to the login screen.
  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.setQueryData(["me"], { user: null });
      queryClient.removeQueries({ queryKey: ["day"] });
    };
    window.addEventListener("hisab:unauthorized", onUnauthorized);
    return () => window.removeEventListener("hisab:unauthorized", onUnauthorized);
  }, [queryClient]);

  const dayQuery = useQuery({
    queryKey: ["day", date],
    queryFn: () => api.getDay({ date }),
    enabled: !!user,
  });
  const day = dayQuery.data;
  const isToday = date === todayLocal();

  if (meQuery.isPending) {
    return (
      <div className="relative min-h-full text-[var(--text)]">
        <VideoBackground />
        <main className="relative z-10 mx-auto w-full max-w-2xl px-4 pb-10">
          <p className="py-16 text-center text-[var(--dim)]">হিসাব লোড হচ্ছে…</p>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative min-h-full text-[var(--text)]">
        <AuthBackground />
        <AuthScreen
          initialMode={resetToken ? "reset" : "login"}
          resetToken={resetToken}
          notice=""
          onAuthed={(u) => {
            queryClient.setQueryData(["me"], { user: u });
            queryClient.invalidateQueries({ queryKey: ["day"] });
          }}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-full text-[var(--text)]">
      <VideoBackground />
      <div
        className={`drawer-overlay ${menuOpen ? "open" : ""}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />
      <aside className={`drawer ${menuOpen ? "open" : ""}`} aria-label="পেজ মেনু">
        <div className="mb-1 flex items-center justify-between">
          <p className="text-xl font-semibold">Agent Cash</p>
          <button
            type="button"
            aria-label="মেনু বন্ধ করো"
            onClick={() => setMenuOpen(false)}
            className="icon-btn h-9 w-9 bg-[var(--surface-alt)]"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>
        <p className="mb-4 truncate text-sm text-[var(--dim)]">{user.email}</p>
        <nav className="space-y-1" aria-label="পেজ">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={page === t.id}
              onClick={() => {
                setPage(t.id);
                setMenuOpen(false);
              }}
              className={`block w-full rounded-[10px] px-4 py-3 text-left text-base font-medium transition-colors ${
                page === t.id
                  ? "bg-[var(--ink)] text-[var(--on-ink)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-alt)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </aside>
      <main
        className="relative z-10 mx-auto w-full max-w-2xl px-4 pb-10"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        {/* date picker — applies to every page */}
        <header className="pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                aria-label="মেনু খোলো"
                onClick={() => setMenuOpen(true)}
                className="icon-btn h-10 w-10 shrink-0 bg-[var(--surface-alt)]"
              >
                <Menu size={20} strokeWidth={1.8} />
              </button>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold leading-tight">Agent Cash</p>
                <p className="truncate text-xs text-[var(--dim)]">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn-quiet shrink-0 text-sm"
              onClick={async () => {
                await auth.logout().catch(() => {});
                queryClient.setQueryData(["me"], { user: null });
                queryClient.removeQueries({ queryKey: ["day"] });
              }}
            >
              <LogOut size={15} strokeWidth={1.5} />
              লগআউট
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="আগের দিন"
              onClick={() => setDate(shiftDate(date, -1))}
              className="icon-btn h-10 w-10 shrink-0 bg-[var(--surface-alt)]"
            >
              <ChevronLeft size={18} strokeWidth={1.5} />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-xl font-medium leading-tight">{bengaliDate(date)}</p>
              <label className="mt-0.5 flex items-center justify-center gap-1 text-sm text-[var(--dim)]">
                <CalendarDays size={16} strokeWidth={1.5} />
                <span>তারিখ বদলাও</span>
                <input
                  type="date"
                  aria-label="তারিখ বাছো"
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                  className="tnum bg-transparent font-medium text-[var(--text)] outline-none"
                />
              </label>
            </div>
            <button
              type="button"
              aria-label="পরের দিন"
              onClick={() => setDate(shiftDate(date, 1))}
              className="icon-btn h-10 w-10 shrink-0 bg-[var(--surface-alt)]"
            >
              <ChevronRight size={18} strokeWidth={1.5} />
            </button>
          </div>
          {!isToday ? (
            <div className="mt-2 text-center">
              <button
                type="button"
                onClick={() => setDate(todayLocal())}
                className="btn-quiet px-4 text-sm"
              >
                আজকের তারিখে ফিরো
              </button>
            </div>
          ) : null}
          <div className="mt-3">
            <PdfBar date={date} day={day} />
          </div>
        </header>

        <p className="mt-3 text-lg font-semibold">
          {TABS.find((t) => t.id === page)?.label}
        </p>

        <AgentPanel
          date={date}
          page={page}
          onApplied={async () => {
            // Refetch first, then remount the page form so agent-made
            // changes appear in the fields immediately.
            await queryClient.invalidateQueries({ queryKey: ["day", date] });
            setSyncNonce((n) => n + 1);
          }}
        />

        {dayQuery.isPending ? (
          <p className="py-10 text-center text-[var(--dim)]">হিসাব লোড হচ্ছে…</p>
        ) : dayQuery.isError || !day ? (
          <div className="py-10 text-center">
            <p className="text-[var(--danger)]">হিসাব লোড হয়নি।</p>
            <button
              type="button"
              onClick={() => dayQuery.refetch()}
              className="btn-primary mt-3 px-5"
            >
              আবার চেষ্টা করো
            </button>
          </div>
        ) : (
          <div key={`${date}-${syncNonce}`}>
            {page === "hisab" ? <HisabPage date={date} day={day} /> : null}
            {page === "openingClosing" ? (
              <OpeningClosingPage date={date} day={day} />
            ) : null}
            {page === "grandBalance" ? (
              <GrandBalancePage
                date={date}
                day={day}
                onNext={async () => {
                  await queryClient.invalidateQueries({ queryKey: ["day", date] });
                  setSyncNonce((n) => n + 1);
                  setPage("cashRegister");
                }}
              />
            ) : null}
            {page === "cashRegister" ? <CashRegisterPage date={date} day={day} /> : null}
          </div>
        )}
      </main>
    </div>
  );
}
