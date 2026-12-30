// Bangla/English UI language. Bengali strings are the app's original
// wording verbatim; English is a short, button-length translation.
// Server-returned messages (auth/agent replies) stay Bengali for now.
// The voice agent parser is untouched: it accepts Bengali, Roman and
// English commands regardless of the UI language chosen here.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { bengaliDate } from "./money";

export type Lang = "bn" | "en";

const STORAGE_KEY = "agent-cash-lang";

const bn = {
  // common
  save: "সেভ করো",
  saving: "সেভ হচ্ছে…",
  saved: "সেভ হয়েছে",
  saveFailed: "সেভ হয়নি — আবার চেষ্টা করো।",
  invalidNumber: "সংখ্যা ঠিক করে লেখো",
  invalidNumberPeriod: "সংখ্যা ঠিক করে লেখো।",
  retry: "আবার চেষ্টা করো",
  loadingHisab: "হিসাব লোড হচ্ছে…",
  loadFailed: "হিসাব লোড হয়নি।",
  language: "ভাষা",

  // pages / drawer / header
  pageHisab: "হিসাব",
  pageOpeningClosing: "Opening – Closing",
  pageGrandBalance: "Grand Balance",
  pageCashRegister: "Cash Register",
  logout: "লগআউট",
  menuOpen: "মেনু খোলো",
  menuClose: "মেনু বন্ধ করো",
  drawerLabel: "পেজ মেনু",
  pagesLabel: "পেজ",
  prevDay: "আগের দিন",
  nextDay: "পরের দিন",
  changeDate: "তারিখ বদলাও",
  pickDate: "তারিখ বাছো",
  backToToday: "আজকের তারিখে ফিরো",

  // hisab page
  closingBalance: "Closing Balance",
  openingBalance: "Opening Balance",
  countedCash: "গোনা নগদ (হাতে গুনে)",
  countedMatched: "গোনা নগদ মিলেছে",
  countedMore: "গোনা নগদ বেশি {amount}",
  countedLess: "গোনা নগদ কম {amount}",
  addTransaction: "লেনদেন যোগ করো",
  txTypeLabel: "লেনদেনের ধরন",
  txDeposit: "জমা",
  txWithdrawal: "উত্তোলন",
  txCommission: "কমিশন",
  txExpense: "খরচ",
  txAmount: "{label}র পরিমাণ",
  noteOptional: "নোট (ঐচ্ছিক)",
  txNoteLabel: "লেনদেনের নোট",
  notePlaceholder: "কার কাছ থেকে / কেন",
  addTx: "{label} যোগ করো",
  addFailed: "যোগ হয়নি — আবার চেষ্টা করো।",
  amountFix: "পরিমাণটা ঠিক করে লেখো।",
  todayTx: "আজকের লেনদেন",
  noTx: "আজ এখনো কোনো লেনদেন নেই। উপরে থেকে যোগ করো, বা ভয়েসে বলো — “জমা দশ হাজার”।",
  balanceAfter: "ব্যালান্স {amount}",
  deleteTx: "{label} {amount} মুছে ফেলো",
  totalDeposit: "মোট জমা",
  totalWithdrawal: "মোট উত্তোলন",
  totalCommission: "মোট কমিশন",
  totalExpense: "মোট খরচ",

  // opening–closing page
  ocTitle: "Opening – Closing Balance",
  ocFormula:
    "Closing Balance = Opening Balance + Agent give cash − Agent took cash",
  agentGive: "Agent give cash (+)",
  agentTook: "Agent took cash (−)",
  ocHint: "তিনটা ঘরই পূরণ করলে Closing নিজে নিজে হিসাব হবে।",
  ocNegative: "Closing ঋণাত্মক — Agent took cash বেশি হয়ে গেছে।",

  // grand balance page
  gbTitle: "Grand Balance মেলানো",
  inputGrand: "Input Grand Balance",
  motherBalance: "Mother Balance",
  cashRegisterPlus: "Cash Register (+)",
  balance: "Balance",
  officeCommission: "Office commission (−)",
  totalBalance: "Total Balance",
  diffGrand: "Difference Grand Balance",
  lockGrand: "Input Grand Balance লক করো",
  unlockGrand: "Input Grand Balance আনলক করো",
  lockedBtn: "লক করা — আনলক করো",
  lockBtn: "লক করো",
  matchedSuffix: " — মিলেছে",
  diffMismatch: "মিলেনি — পার্থক্য {amount}।",
  lockFailed: "লক বদলানো যায়নি — আবার চেষ্টা করো।",
  nextToCashRegister: "Next — Cash Register-এ যাও",
  nextHint:
    "Next চাপলে Cash Register-এর টাকাটা পরের পেজের Input Cash Register-এ বসে যাবে।",

  // cash register page
  crTitle: "Cash Register",
  inputCashRegister: "Input Cash Register",
  lineName: "নাম",
  lineNameLabel: "লাইন {n}-এর নাম",
  lineFallback: "লাইন {n}",
  amountMinus: "টাকা (−)",
  lineAmountLabel: "{name}-এর টাকা",
  deleteLine: "{name} মুছে ফেলো",
  addLine: "ADD",
  cash: "CASH",
  cashNegative: "CASH ঋণাত্মক — লাইনগুলোর যোগ Input-এর চেয়ে বেশি।",
  noteCounting: "নোট গণনা",
  expand: "খুলো",
  collapse: "ছোট করো",
  noteCountLabel: "{d} টাকার নোট কয়টা",
  pieces: "টি",
  totalNotes: "মোট নোটের টাকা",
  notesMatched: "নোট গণনা CASH-এর সাথে মিলেছে",
  notesMore: "CASH-এর চেয়ে বেশি {amount}",
  notesLess: "CASH-এর চেয়ে কম {amount}",

  // voice agent
  agentTitle: "ভয়েস এজেন্ট",
  soundOn: "শব্দ চালু",
  soundOff: "শব্দ বন্ধ",
  voiceOn: "ভয়েস চালু করো",
  voiceOff: "ভয়েস বন্ধ করো",
  agentError: "দুঃখিত, এখন কাজটা হলো না। আবার চেষ্টা করো।",
  thinking: "হিসাব করছি…",
  stopListening: "শোনা বন্ধ করো",
  speakByVoice: "ভয়েসে বলো",
  agentInputLabel: "এজেন্টকে লিখে বলো",
  listening: "শুনছি… বলো",
  send: "পাঠাও",
  voiceUnsupported:
    "এই ব্রাউজারে ভয়েস শোনা যায় না — লিখে পাঠাও, উত্তর লেখায় আসবে।",
  hintHisab: "বলো বা লেখো: “জমা দশ হাজার”, “উত্তোলন পাঁচ হাজার”",
  hintOpeningClosing: "বলো বা লেখো: “Agent give cash পঞ্চাশ হাজার”",
  hintGrandBalance: "বলো বা লেখো: “Mother Balance এক লাখ”, “লক করো”",
  hintCashRegister: "বলো বা লেখো: “এক হাজার টাকার নোট ত্রিশটা”",

  // PDF bar + share text
  pdfDownload: "PDF ডাউনলোড",
  pdfMaking: "PDF তৈরি হচ্ছে…",
  pdfShare: "PDF শেয়ার করো",
  pdfReady: "PDF তৈরি — নিচের লিংকে চাপ দিয়ে খুলো/সেভ করো, বা এখানেই দেখো।",
  pdfFailed: "PDF তৈরি হয়নি — আবার চেষ্টা করো।",
  shared: "শেয়ার করা হয়েছে।",
  shareCancelledPdf: "শেয়ার বাতিল করা হয়েছে — PDF সেভ হয়নি।",
  pdfMakingShare: "PDF তৈরি হচ্ছে — তৈরি হলে আবার ‘PDF শেয়ার করো’ চাপ দাও।",
  sharedAsText: "হিসাবটা লেখা হিসেবে শেয়ার করা হয়েছে।",
  shareCancelled: "শেয়ার বাতিল করা হয়েছে।",
  copied: "হিসাবটা কপি করা হয়েছে — WhatsApp-এ পেস্ট করে পাঠাতে পারো।",
  shareFailed: "শেয়ার করা যায়নি — নিচের লিংক থেকে PDF খুলো/সেভ করো।",
  pdfOpen: "PDF খুলো / সেভ করো",
  previewClose: "প্রিভিউ বন্ধ করো",
  previewOpen: "PDF এখানেই দেখো",
  pdfFrameTitle: "{date} তারিখের হিসাবের PDF",
  matchedParen: "(মিলেছে)",
  notesTotalShare: "নোট মোট",

  // auth
  loginTitle: "লগইন করো",
  signupTitle: "অ্যাকাউন্ট খোলো",
  forgotTitle: "পাসওয়ার্ড ভুলে গেছো?",
  resetTitle: "নতুন পাসওয়ার্ড বসাও",
  loginBtn: "লগইন",
  signupBtn: "অ্যাকাউন্ট খোলো",
  forgotBtn: "Reset link পাঠাও",
  resetBtn: "পাসওয়ার্ড বদলাও",
  email: "ইমেইল",
  emailPlaceholder: "tomar@email.com",
  password: "পাসওয়ার্ড",
  newPassword: "নতুন পাসওয়ার্ড",
  confirmPassword: "পাসওয়ার্ড আবার লেখো",
  minChars: "কমপক্ষে ৮ অক্ষর",
  pleaseWait: "একটু অপেক্ষা করো…",
  noAccount: "অ্যাকাউন্ট নেই?",
  forgotLink: "পাসওয়ার্ড ভুলে গেছো?",
  backToLogin: "লগইনে ফিরো",
  passwordMismatch: "দুইবারের পাসওয়ার্ড মিলেনি।",
  authFailed: "কাজটা হয়নি — আবার চেষ্টা করো।",
  hidePassword: "পাসওয়ার্ড লুকাও",
  showPassword: "পাসওয়ার্ড দেখো",
} as const;

export type I18nKey = keyof typeof bn;

const en: Record<I18nKey, string> = {
  save: "Save",
  saving: "Saving…",
  saved: "Saved",
  saveFailed: "Couldn't save — try again.",
  invalidNumber: "Enter a valid number",
  invalidNumberPeriod: "Enter a valid number.",
  retry: "Try again",
  loadingHisab: "Loading hisab…",
  loadFailed: "Hisab didn't load.",
  language: "Language",

  pageHisab: "Ledger",
  pageOpeningClosing: "Opening – Closing",
  pageGrandBalance: "Grand Balance",
  pageCashRegister: "Cash Register",
  logout: "Log out",
  menuOpen: "Open menu",
  menuClose: "Close menu",
  drawerLabel: "Page menu",
  pagesLabel: "Pages",
  prevDay: "Previous day",
  nextDay: "Next day",
  changeDate: "Change date",
  pickDate: "Pick a date",
  backToToday: "Back to today",

  closingBalance: "Closing Balance",
  openingBalance: "Opening Balance",
  countedCash: "Counted cash (by hand)",
  countedMatched: "Counted cash matches",
  countedMore: "Counted cash is {amount} more",
  countedLess: "Counted cash is {amount} less",
  addTransaction: "Add transaction",
  txTypeLabel: "Transaction type",
  txDeposit: "Deposit",
  txWithdrawal: "Withdrawal",
  txCommission: "Commission",
  txExpense: "Expense",
  txAmount: "{label} amount",
  noteOptional: "Note (optional)",
  txNoteLabel: "Transaction note",
  notePlaceholder: "From whom / why",
  addTx: "Add {label}",
  addFailed: "Couldn't add — try again.",
  amountFix: "Enter a valid amount.",
  todayTx: "Today's transactions",
  noTx: 'No transactions yet today. Add one above, or say it by voice — "deposit ten thousand".',
  balanceAfter: "Balance {amount}",
  deleteTx: "Delete {label} {amount}",
  totalDeposit: "Total deposits",
  totalWithdrawal: "Total withdrawals",
  totalCommission: "Total commission",
  totalExpense: "Total expenses",

  ocTitle: "Opening – Closing Balance",
  ocFormula:
    "Closing Balance = Opening Balance + Agent give cash − Agent took cash",
  agentGive: "Agent give cash (+)",
  agentTook: "Agent took cash (−)",
  ocHint: "Fill all three fields and Closing calculates itself.",
  ocNegative: "Closing is negative — Agent took cash is too much.",

  gbTitle: "Grand Balance",
  inputGrand: "Input Grand Balance",
  motherBalance: "Mother Balance",
  cashRegisterPlus: "Cash Register (+)",
  balance: "Balance",
  officeCommission: "Office commission (−)",
  totalBalance: "Total Balance",
  diffGrand: "Difference Grand Balance",
  lockGrand: "Lock Input Grand Balance",
  unlockGrand: "Unlock Input Grand Balance",
  lockedBtn: "Locked — unlock",
  lockBtn: "Lock",
  matchedSuffix: " — matched",
  diffMismatch: "Doesn't match — difference {amount}.",
  lockFailed: "Couldn't change the lock — try again.",
  nextToCashRegister: "Next — go to Cash Register",
  nextHint:
    "Pressing Next puts the Cash Register amount into Input Cash Register on the next page.",

  crTitle: "Cash Register",
  inputCashRegister: "Input Cash Register",
  lineName: "Name",
  lineNameLabel: "Line {n} name",
  lineFallback: "Line {n}",
  amountMinus: "Amount (−)",
  lineAmountLabel: "{name} amount",
  deleteLine: "Delete {name}",
  addLine: "ADD",
  cash: "CASH",
  cashNegative: "CASH is negative — the lines add up to more than Input.",
  noteCounting: "Note counting",
  expand: "Open",
  collapse: "Collapse",
  noteCountLabel: "How many {d} taka notes",
  pieces: "pcs",
  totalNotes: "Total note amount",
  notesMatched: "Note count matches CASH",
  notesMore: "{amount} more than CASH",
  notesLess: "{amount} less than CASH",

  agentTitle: "Voice agent",
  soundOn: "Sound on",
  soundOff: "Sound off",
  voiceOn: "Turn voice on",
  voiceOff: "Turn voice off",
  agentError: "Sorry, that didn't work. Try again.",
  thinking: "Working…",
  stopListening: "Stop listening",
  speakByVoice: "Speak by voice",
  agentInputLabel: "Type to the agent",
  listening: "Listening… speak",
  send: "Send",
  voiceUnsupported:
    "Voice isn't available in this browser — type instead, replies come as text.",
  hintHisab: 'Say or type: "deposit ten thousand", "withdraw five thousand"',
  hintOpeningClosing: 'Say or type: "Agent give cash fifty thousand"',
  hintGrandBalance: 'Say or type: "Mother Balance one lakh", "lock it"',
  hintCashRegister: 'Say or type: "thirty 1000 taka notes"',

  pdfDownload: "Download PDF",
  pdfMaking: "Making PDF…",
  pdfShare: "Share PDF",
  pdfReady: "PDF ready — tap the link below to open/save it, or view it here.",
  pdfFailed: "Couldn't make the PDF — try again.",
  shared: "Shared.",
  shareCancelledPdf: "Share cancelled — PDF not saved.",
  pdfMakingShare: 'Making the PDF — when it\'s ready, tap "Share PDF" again.',
  sharedAsText: "Shared the hisab as text.",
  shareCancelled: "Share cancelled.",
  copied: "Copied — paste it into WhatsApp to send.",
  shareFailed: "Couldn't share — open/save the PDF from the link below.",
  pdfOpen: "Open / save PDF",
  previewClose: "Close preview",
  previewOpen: "View PDF here",
  pdfFrameTitle: "Hisab PDF for {date}",
  matchedParen: "(matched)",
  notesTotalShare: "Notes total",

  loginTitle: "Log in",
  signupTitle: "Create account",
  forgotTitle: "Forgot password?",
  resetTitle: "Set a new password",
  loginBtn: "Log in",
  signupBtn: "Create account",
  forgotBtn: "Send reset link",
  resetBtn: "Change password",
  email: "Email",
  emailPlaceholder: "your@email.com",
  password: "Password",
  newPassword: "New password",
  confirmPassword: "Repeat password",
  minChars: "At least 8 characters",
  pleaseWait: "Please wait…",
  noAccount: "No account?",
  forgotLink: "Forgot password?",
  backToLogin: "Back to login",
  passwordMismatch: "The two passwords don't match.",
  authFailed: "That didn't work — try again.",
  hidePassword: "Hide password",
  showPassword: "Show password",
};

const DICT: Record<Lang, Record<I18nKey, string>> = { bn, en };

export type Translate = (
  key: I18nKey,
  vars?: Record<string, string | number>,
) => string;

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
}

const LangContext = createContext<LangContextValue>({
  lang: "bn",
  setLang: () => {},
  t: (key) => bn[key],
});

function initialLang(): Lang {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "bn";
  } catch {
    return "bn";
  }
}

export function LangProvider(props: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* device storage unavailable */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback<Translate>(
    (key, vars) => {
      let s: string = DICT[lang][key] ?? bn[key];
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          s = s.split(`{${k}}`).join(String(v));
        }
      }
      return s;
    },
    [lang],
  );

  return (
    <LangContext.Provider value={{ lang, setLang, t }}>
      {props.children}
    </LangContext.Provider>
  );
}

export function useLang(): LangContextValue {
  return useContext(LangContext);
}

const EN_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Header/share date in the UI language; amounts keep ৳ + lakh grouping. */
export function formatDate(lang: Lang, date: string): string {
  if (lang === "bn") return bengaliDate(date);
  const d = new Date(`${date}T00:00:00`);
  const day = EN_DAYS[d.getDay()] ?? "";
  const month = EN_MONTHS[d.getMonth()] ?? "";
  return `${day}, ${d.getDate()} ${month} ${d.getFullYear()}`;
}

/** Small "বাংলা | English" segmented control (drawer + auth card). */
export function LangToggle(props: { className?: string }) {
  const { lang, setLang, t } = useLang();
  const options: { id: Lang; label: string }[] = [
    { id: "bn", label: "বাংলা" },
    { id: "en", label: "English" },
  ];
  return (
    <div
      role="group"
      aria-label={`${t("language")} / Language`}
      className={`inline-flex rounded-[10px] bg-[var(--surface-alt)] p-0.5 ${props.className ?? ""}`}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={lang === o.id}
          onClick={() => setLang(o.id)}
          className={`min-h-11 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
            lang === o.id
              ? "bg-[var(--ink)] text-[var(--on-ink)]"
              : "text-[var(--dim)]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
