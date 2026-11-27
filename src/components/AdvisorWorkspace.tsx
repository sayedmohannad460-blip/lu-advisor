"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatPanel from "./advisor/ChatPanel";
import CoursePlanner from "./advisor/CoursePlanner";
import EvaluationPanel, { CreditMeter, StatusBadge } from "./advisor/EvaluationPanel";
import PrintChecklist from "./advisor/PrintChecklist";
import { dictionaries } from "./advisor/i18n";
import {
  IconArrowRight,
  IconBook,
  IconChat,
  IconHome,
  IconPlay,
  IconPrinter,
  IconRefresh,
  IconShield,
  IconSparkle,
} from "./advisor/icons";
import type {
  ChatMessage,
  Course,
  ElectiveGroup,
  EvaluationResult,
  Lang,
  Year,
} from "./advisor/types";
import {
  MAX_MESSAGE_LENGTH,
  MAX_STORED_MESSAGES,
  SESSION_KEY,
  describeHttpError,
  isEvaluationResult,
  makeId,
  parseSession,
  textDir,
  toApiLang,
} from "./advisor/utils";

export interface AdvisorWorkspaceProps {
  academicYear: string;
  section: string;
  l1Courses: Course[];
  l2Courses: Course[];
  l3Courses: Course[];
  electiveGroups: ElectiveGroup[];
  creditLimitForFullL3: number;
}

type SectionId = "overview" | "planner" | "advisor";

const UNDOCUMENTED_QUERY = "ما هي رسوم التسجيل ومواعيد الامتحانات؟";
const DEFAULT_YEAR: Year = "L3";

function formatStamp(lang: Lang) {
  const locale = lang === "ar" ? "ar-LB" : lang === "fr" ? "fr-FR" : "en-GB";
  return new Date().toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AdvisorWorkspace({
  academicYear,
  section,
  l1Courses,
  l2Courses,
  l3Courses,
  electiveGroups,
  creditLimitForFullL3,
}: AdvisorWorkspaceProps) {
  /* ---------- persisted (sessionStorage) state ---------- */
  const [activeYear, setActiveYear] = useState<Year>(DEFAULT_YEAR);
  const [selectedL2Codes, setSelectedL2Codes] = useState<string[]>([]);
  const [selectedElectiveCodes, setSelectedElectiveCodes] = useState<string[]>([]);
  const [preferredLanguage, setPreferredLanguage] = useState<Lang>("en");
  const [hasConfirmedL2, setHasConfirmedL2] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);

  /* ---------- transient UI state ---------- */
  const [hydrated, setHydrated] = useState(false);
  const [draft, setDraft] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("overview");
  const [printDate, setPrintDate] = useState("");

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatBusy = useRef(false);
  const evalSeq = useRef(0);
  const chatSeq = useRef(0);

  const t = dictionaries[preferredLanguage];

  const l2Codes = useMemo(() => new Set(l2Courses.map((c) => c.code)), [l2Courses]);
  const electiveCodes = useMemo(
    () =>
      new Set(
        electiveGroups.filter((g) => g.semester === 5 || g.semester === 6).flatMap((g) => g.offered_codes)
      ),
    [electiveGroups]
  );

  /* ---------- hydrate from sessionStorage (never localStorage) ---------- */
  useEffect(() => {
    // Read the external store (sessionStorage) after mount so SSR markup stays identical.
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.sessionStorage.getItem(SESSION_KEY);
        const saved = raw ? parseSession(raw, l2Codes, electiveCodes) : null;
        if (saved) {
          if (saved.activeYear) setActiveYear(saved.activeYear);
          if (saved.selectedL2Codes) setSelectedL2Codes(saved.selectedL2Codes);
          if (saved.selectedElectiveCodes) setSelectedElectiveCodes(saved.selectedElectiveCodes);
          if (saved.preferredLanguage) setPreferredLanguage(saved.preferredLanguage);
          if (saved.hasConfirmedL2 !== undefined) setHasConfirmedL2(saved.hasConfirmedL2);
          if (saved.messages) setMessages(saved.messages);
          if (saved.evaluation !== undefined) setEvaluation(saved.evaluation);
        }
      } catch {
        // sessionStorage unavailable (privacy mode) — continue with in-memory state
      }
      setHydrated(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [l2Codes, electiveCodes]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          activeYear,
          selectedL2Codes,
          selectedElectiveCodes,
          preferredLanguage,
          hasConfirmedL2,
          messages: messages.slice(-MAX_STORED_MESSAGES),
          evaluation,
        })
      );
    } catch {
      // quota exceeded / unavailable — ignore
    }
  }, [hydrated, activeYear, selectedL2Codes, selectedElectiveCodes, preferredLanguage, hasConfirmedL2, messages, evaluation]);

  useEffect(() => {
    document.documentElement.lang = preferredLanguage;
    document.documentElement.dir = preferredLanguage === "ar" ? "rtl" : "ltr";
  }, [preferredLanguage]);

  /* ---------- print timestamp + active section tracking ---------- */
  useEffect(() => {
    const stamp = () => setPrintDate(formatStamp(preferredLanguage));
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, [preferredLanguage]);

  useEffect(() => {
    const ids: SectionId[] = ["overview", "advisor", "planner"];
    const els = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) setActiveSection(visible[0].target.id as SectionId);
      },
      { rootMargin: "-35% 0px -55% 0px", threshold: [0, 0.25, 0.5, 1] }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  /* ---------- derived ---------- */
  const courseByCode = useMemo(
    () => new Map([...l1Courses, ...l2Courses, ...l3Courses].map((c) => [c.code, c] as const)),
    [l1Courses, l2Courses, l3Courses]
  );
  const selectedL2Courses = useMemo(
    () => selectedL2Codes.map((c) => courseByCode.get(c)).filter((c): c is Course => Boolean(c)),
    [selectedL2Codes, courseByCode]
  );
  const selectedElectiveCourses = useMemo(
    () => selectedElectiveCodes.map((c) => courseByCode.get(c)).filter((c): c is Course => Boolean(c)),
    [selectedElectiveCodes, courseByCode]
  );
  const selectedL2Credits = selectedL2Courses.reduce((s, c) => s + c.credits, 0);

  /** Preset 3: real L2 courses whose credits sum strictly above the limit (e.g. 15 cr). */
  const overLimitPreset = useMemo(() => {
    const pool = [...l2Courses]
      .filter((c) => c.required && c.offered)
      .sort((a, b) => b.credits - a.credits || a.code.localeCompare(b.code));
    const codes: string[] = [];
    let credits = 0;
    for (const c of pool) {
      if (credits > creditLimitForFullL3) break;
      codes.push(c.code);
      credits += c.credits;
    }
    return { codes, credits };
  }, [l2Courses, creditLimitForFullL3]);

  const quickPrompts = useMemo(() => [...t.quickPrompts, t.arabicPrompt], [t]);

  /* ---------- navigation ---------- */
  const scrollToSection = useCallback((id: SectionId) => {
    if (id === "overview") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const focusChat = useCallback(() => {
    scrollToSection("advisor");
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 450);
  }, [scrollToSection]);

  /* ---------- API: rules engine ---------- */
  const runEvaluation = useCallback(
    async (l2: string[], electives: string[]) => {
      const seq = ++evalSeq.current;
      const lang = preferredLanguage;
      const dict = dictionaries[lang];
      setHasConfirmedL2(true);
      setEvalLoading(true);
      setEvalError(null);
      try {
        const res = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            outstandingCourseCodes: l2,
            selectedElectiveCodes: electives,
            preferredLanguage: toApiLang(lang),
            hasCompleteInfo: true,
          }),
        });
        if (!res.ok) {
          const msg = await describeHttpError(res, dict);
          if (seq === evalSeq.current) setEvalError(msg);
          return;
        }
        const data: unknown = await res.json().catch(() => null);
        if (seq !== evalSeq.current) return;
        if (isEvaluationResult(data)) setEvaluation(data);
        else setEvalError(dict.errors.invalidResponse);
      } catch {
        if (seq === evalSeq.current) setEvalError(dict.errors.network);
      } finally {
        if (seq === evalSeq.current) setEvalLoading(false);
      }
    },
    [preferredLanguage]
  );

  /* ---------- API: AI advisor ---------- */
  const appendMessage = useCallback((role: ChatMessage["role"], content: string) => {
    setMessages((prev) =>
      [...prev, { id: makeId(), role, content, createdAt: Date.now() }].slice(-MAX_STORED_MESSAGES)
    );
  }, []);

  const sendMessage = useCallback(
    async (raw: string) => {
      const message = raw.trim();
      if (!message || chatBusy.current) return;
      if (message.length > MAX_MESSAGE_LENGTH) {
        appendMessage("error", t.chat.tooLong(MAX_MESSAGE_LENGTH));
        return;
      }
      chatBusy.current = true;
      const seq = ++chatSeq.current;
      appendMessage("user", message);
      setDraft("");
      setChatLoading(true);
      try {
        const res = await fetch("/api/advisor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            outstandingCourseCodes: selectedL2Codes,
            selectedElectiveCodes: selectedElectiveCodes,
            hasConfirmedL2Status: hasConfirmedL2,
            preferredLanguage: toApiLang(preferredLanguage),
          }),
        });
        if (!res.ok) {
          const msg = await describeHttpError(res, t);
          if (seq === chatSeq.current) appendMessage("error", msg);
          return;
        }
        const data: unknown = await res.json().catch(() => null);
        if (seq !== chatSeq.current) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        const reply = obj && typeof obj.reply === "string" ? obj.reply.trim() : "";
        appendMessage(reply ? "assistant" : "error", reply || t.errors.invalidResponse);
        if (obj && isEvaluationResult(obj.evaluation)) {
          setEvaluation(obj.evaluation);
          setEvalError(null);
        }
      } catch {
        if (seq === chatSeq.current) appendMessage("error", t.errors.network);
      } finally {
        if (seq === chatSeq.current) {
          chatBusy.current = false;
          setChatLoading(false);
        }
      }
    },
    [appendMessage, hasConfirmedL2, preferredLanguage, selectedElectiveCodes, selectedL2Codes, t]
  );

  /* ---------- planner handlers ---------- */
  const toggleL2 = useCallback(
    (code: string) => {
      const next = selectedL2Codes.includes(code)
        ? selectedL2Codes.filter((c) => c !== code)
        : [...selectedL2Codes, code];
      setSelectedL2Codes(next);
      // explicit L2 selection confirms the student's L2 status
      setHasConfirmedL2(next.length > 0);
    },
    [selectedL2Codes]
  );

  const toggleElective = useCallback((code: string, group: ElectiveGroup) => {
    setSelectedElectiveCodes((prev) => {
      if (prev.includes(code)) return prev.filter((c) => c !== code);
      if (group.choose === 1) {
        return [...prev.filter((c) => !group.offered_codes.includes(c)), code];
      }
      const inGroup = prev.filter((c) => group.offered_codes.includes(c)).length;
      return inGroup >= group.choose ? prev : [...prev, code];
    });
  }, []);

  const clearSelections = useCallback(() => {
    setSelectedL2Codes([]);
    setSelectedElectiveCodes([]);
    setHasConfirmedL2(false);
  }, []);

  /* ---------- live demo presets ---------- */
  const presetFullL3 = () => {
    setSelectedL2Codes([]);
    void runEvaluation([], selectedElectiveCodes);
  };
  const presetTenCredits = () => {
    const codes = ["I2204", "I2206"];
    setSelectedL2Codes(codes);
    void runEvaluation(codes, selectedElectiveCodes);
  };
  const presetOverLimit = () => {
    setSelectedL2Codes(overLimitPreset.codes);
    void runEvaluation(overLimitPreset.codes, selectedElectiveCodes);
  };
  const presetUndocumented = () => {
    focusChat();
    void sendMessage(UNDOCUMENTED_QUERY);
  };

  /* ---------- header actions ---------- */
  const resetSession = () => {
    try {
      window.sessionStorage.clear();
    } catch {
      // ignore
    }
    evalSeq.current++;
    chatSeq.current++;
    chatBusy.current = false;
    setActiveYear(DEFAULT_YEAR);
    setSelectedL2Codes([]);
    setSelectedElectiveCodes([]);
    setPreferredLanguage("en");
    setHasConfirmedL2(false);
    setMessages([]);
    setEvaluation(null);
    setDraft("");
    setChatLoading(false);
    setEvalLoading(false);
    setEvalError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const printPlan = () => {
    setPrintDate(formatStamp(preferredLanguage));
    window.setTimeout(() => window.print(), 50);
  };

  const navItems: { id: SectionId; label: string; icon: typeof IconHome }[] = [
    { id: "overview", label: t.nav.overview, icon: IconHome },
    { id: "planner", label: t.nav.planner, icon: IconBook },
    { id: "advisor", label: t.nav.advisor, icon: IconChat },
  ];

  const contextNote = hasConfirmedL2
    ? t.chat.contextConfirmed(selectedL2Codes.length, selectedL2Credits, selectedElectiveCodes.length)
    : t.chat.contextUnconfirmed;

  type PresetKey = "p1" | "p2" | "p3" | "p4";
  const presets: { key: PresetKey; title: string; desc: string; kind: "eval" | "chat" }[] = [
    { key: "p1", title: t.demo.p1, desc: t.demo.p1d, kind: "eval" },
    { key: "p2", title: t.demo.p2, desc: t.demo.p2d, kind: "eval" },
    {
      key: "p3",
      title: t.demo.p3(creditLimitForFullL3),
      desc: t.demo.p3d(overLimitPreset.codes.join(" + "), overLimitPreset.credits),
      kind: "eval",
    },
    { key: "p4", title: t.demo.p4, desc: t.demo.p4d, kind: "chat" },
  ];
  const runPreset = (key: PresetKey) => {
    if (key === "p1") presetFullL3();
    else if (key === "p2") presetTenCredits();
    else if (key === "p3") presetOverLimit();
    else presetUndocumented();
  };

  return (
    <>
      <div
        dir={preferredLanguage === "ar" ? "rtl" : "ltr"}
        className="no-print flex min-h-screen flex-col overflow-x-hidden bg-gradient-to-b from-[#F4F7FB] via-[#FAF8F4] to-[#F3F5F8] text-navy-900"
      >
        {/* ================= HEADER & STATUS BAR ================= */}
        <header className="sticky top-0 z-40 border-b border-white/10 bg-navy-900/95 text-white shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6">
            <button
              type="button"
              onClick={() => scrollToSection("overview")}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-start sm:flex-initial sm:gap-3"
              aria-label={t.nav.overview}
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-amber-300/70 bg-[#FAF8F4] p-0.5 shadow-xs">
                <Image
                  src="/lu-ai-logo.webp"
                  alt="LU CS Academic Advisor Logo"
                  width={44}
                  height={44}
                  preload
                  className="h-full w-full rounded-full object-contain"
                />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold leading-tight tracking-tight sm:text-lg">
                  {t.appTitle}
                </span>
                <span className="block truncate text-[10px] text-white/65 sm:text-xs">
                  {t.subtitle} • {academicYear}
                </span>
              </span>
            </button>

            <nav aria-label="Sections" className="ms-auto hidden items-center gap-1 xl:flex">
              {navItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => scrollToSection(id)}
                  aria-current={activeSection === id ? "true" : undefined}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
                    activeSection === id ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="text-base" />
                  {label}
                </button>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 xl:ms-3">
              <div role="group" aria-label={t.languageLabel} className="flex rounded-lg bg-white/10 p-0.5 ring-1 ring-white/15">
                {(["ar", "en", "fr"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setPreferredLanguage(l)}
                    aria-pressed={preferredLanguage === l}
                    className={`min-h-8 rounded-md px-2 py-1 text-xs font-bold transition sm:px-2.5 ${
                      preferredLanguage === l ? "bg-gold-500 text-navy-950" : "text-white/75 hover:text-white"
                    }`}
                  >
                    {l.toUpperCase()}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={resetSession}
                title={t.reset}
                className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-white/85 ring-1 ring-white/20 transition hover:bg-white/10 sm:px-2.5"
              >
                <IconRefresh className="text-sm" />
                <span className="hidden md:inline">{t.reset}</span>
                <span className="sr-only md:hidden">{t.reset}</span>
              </button>
              <button
                type="button"
                onClick={printPlan}
                title={t.printPlan}
                className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-gold-500 px-2 py-1.5 text-xs font-semibold text-navy-950 shadow-sm transition hover:bg-gold-400 sm:px-2.5"
              >
                <IconPrinter className="text-sm" />
                <span className="hidden md:inline">{t.printPlan}</span>
                <span className="sr-only md:hidden">{t.printPlan}</span>
              </button>
            </div>
          </div>

          <div className="border-t border-white/10 bg-navy-950/60">
            <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-3 py-1.5 sm:flex-row sm:items-center sm:gap-3 sm:px-6">
              <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-start">
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
                  <IconShield />
                  {t.privacy}
                </span>
                <span className="truncate text-[11px] text-white/55">
                  {t.printSheet.section} {section} · {academicYear}
                  <span className="hidden md:inline"> · {t.langName}</span>
                </span>
              </div>
              <nav aria-label="Sections" className="grid grid-cols-3 gap-1 sm:ms-auto sm:flex sm:shrink-0 xl:hidden">
                {navItems.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => scrollToSection(id)}
                    aria-current={activeSection === id ? "true" : undefined}
                    className={`min-h-8 truncate rounded-lg px-2 py-1 text-center text-[11px] font-medium transition sm:rounded-full sm:px-2.5 sm:py-0.5 ${
                      activeSection === id ? "bg-white/20 text-white" : "bg-white/5 text-white/70 hover:text-white sm:bg-transparent"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1">
          {/* ================= HERO (entry only) ================= */}
          <section
            id="overview"
            aria-labelledby="hero-title"
            className="relative flex min-h-[210px] items-center overflow-hidden bg-navy-900 sm:min-h-[260px]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/campus-hero.jpeg"
              alt="Lebanese University Faculty of Science campus building"
              className="absolute inset-0 z-0 h-full w-full object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 z-10 bg-linear-to-r from-navy-950/85 via-navy-900/50 to-transparent rtl:bg-linear-to-l"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 z-10 h-20 bg-linear-to-t from-[#F7F9FC]/25 via-navy-950/20 to-transparent"
            />

            <div className="relative z-20 mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-12 lg:py-16">
              <div className="min-w-0 max-w-2xl">
                <span className="inline-flex items-center gap-2 rounded-full bg-navy-950/55 px-3 py-1 text-[11px] font-semibold text-gold-400 ring-1 ring-gold-400/45 backdrop-blur-sm sm:text-xs">
                  <IconSparkle />
                  {t.hero.eyebrow} · {academicYear}
                </span>
                <h1
                  id="hero-title"
                  className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white drop-shadow-[0_2px_10px_rgba(10,26,49,0.75)] sm:mt-4 sm:text-4xl lg:text-5xl"
                >
                  {t.hero.title}
                </h1>
                <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-white/95 drop-shadow-[0_1px_6px_rgba(10,26,49,0.85)] sm:mt-3 sm:text-base">{t.hero.sub}</p>

                <div className="mt-5 sm:mt-6">
                  <button
                    type="button"
                    onClick={focusChat}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold-500 px-5 py-2.5 text-sm font-bold text-navy-950 shadow-lg shadow-navy-950/30 transition hover:-translate-y-0.5 hover:bg-gold-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold-400/40 sm:py-3"
                  >
                    <IconChat className="text-base" />
                    {t.hero.cta}
                    <IconArrowRight className="text-base rtl:rotate-180" />
                  </button>
                </div>

                <div className="mt-4 sm:mt-5">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-white/85 drop-shadow-[0_1px_4px_rgba(10,26,49,0.85)]">{t.hero.tryLabel}</p>
                  <div className="flex flex-wrap gap-2">
                    {t.quickPrompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        disabled={chatLoading}
                        onClick={() => {
                          focusChat();
                          void sendMessage(p);
                        }}
                        className="min-h-9 max-w-full rounded-full bg-navy-950/60 px-3.5 py-1.5 text-start text-xs font-medium text-white ring-1 ring-white/30 backdrop-blur-sm transition hover:bg-navy-900/75 hover:ring-gold-400/70 disabled:opacity-50"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ================= AI ADVISOR (primary focus) ================= */}
          <section id="advisor" aria-label={t.nav.advisor} className="scroll-mt-32 sm:scroll-mt-28">
            <div className="mx-auto grid max-w-7xl gap-5 px-3 py-5 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:py-10">
              <div className="min-w-0">
                <ChatPanel
                  t={t}
                  messages={messages}
                  loading={chatLoading}
                  draft={draft}
                  onDraftChange={setDraft}
                  onSend={(text) => void sendMessage(text)}
                  onClear={() => setMessages([])}
                  inputRef={inputRef}
                  quickPrompts={quickPrompts}
                  contextNote={contextNote}
                  contextConfirmed={hasConfirmedL2}
                />
              </div>

              <aside className="min-w-0 space-y-5 sm:space-y-6">
                <div className="overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-sm">
                  <div className="border-b border-slate-200/80 bg-slate-50/90 px-4 py-3 sm:px-5">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-navy-800">{t.evalPanel.snapshot}</h3>
                  </div>
                  <div className="p-4 sm:p-5">
                    <div>
                      {evaluation ? (
                        <StatusBadge status={evaluation.status} t={t} size="sm" />
                      ) : (
                        <span className="text-sm text-slate-500">{t.evalPanel.noStatus}</span>
                      )}
                    </div>
                    {evaluation?.recommendedForm && (
                      <p className="mt-2 text-sm text-navy-900">
                        <span className="text-slate-500">{t.evalPanel.form}: </span>
                        <strong>{t.form[evaluation.recommendedForm]}</strong>
                      </p>
                    )}
                    <div className="mt-4">
                      <CreditMeter credits={selectedL2Credits} limit={creditLimitForFullL3} t={t} compact />
                    </div>
                    <p className="mt-2 text-xs text-slate-500">{t.evalPanel.electivesSelected(selectedElectiveCodes.length)}</p>
                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById("evaluation")?.scrollIntoView({ behavior: "smooth", block: "start" })
                      }
                      className="mt-3 inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-royal-600 hover:text-royal-700"
                    >
                      {t.evalPanel.viewFull}
                      <IconArrowRight className="rtl:rotate-180" />
                    </button>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-sm">
                  <div className="border-b border-slate-200/80 bg-slate-50/90 px-4 py-3 sm:px-5">
                    <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-navy-800">
                      <IconPlay className="text-gold-500" />
                      {t.demo.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">{t.demo.subtitle}</p>
                  </div>
                  <div className="p-4 sm:p-5">
                    <ol className="space-y-2.5">
                      {presets.map((p, i) => {
                        const busy = p.kind === "eval" ? evalLoading : chatLoading;
                        return (
                          <li key={p.key}>
                            <button
                              type="button"
                              onClick={() => runPreset(p.key)}
                              disabled={busy}
                              className="group flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200/90 bg-slate-50/60 px-3 py-2.5 text-start transition hover:border-royal-500/40 hover:bg-white disabled:cursor-wait disabled:opacity-60"
                            >
                              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-navy-900 text-xs font-bold text-gold-400">
                                {i + 1}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-navy-900">{p.title}</span>
                                <span className="block truncate font-mono text-[11px] text-slate-500">{p.desc}</span>
                              </span>
                              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400 group-hover:text-royal-600">
                                {p.kind === "eval" ? "/evaluate" : "/advisor"}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="mt-3 text-[11px] text-slate-400" dir={textDir(UNDOCUMENTED_QUERY)}>
                      {UNDOCUMENTED_QUERY}
                    </p>
                  </div>
                </div>
              </aside>
            </div>
          </section>

          {/* ================= COURSE PLANNER & RULES ENGINE ================= */}
          <section id="planner" aria-labelledby="planner-title" className="scroll-mt-32 border-t border-slate-200/70 bg-[#F3F5F8]/70 sm:scroll-mt-28">
            <div className="mx-auto grid max-w-7xl gap-5 px-3 py-6 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:py-10">
              <div className="min-w-0">
                <CoursePlanner
                  t={t}
                  lang={preferredLanguage}
                  activeYear={activeYear}
                  onYearChange={setActiveYear}
                  l1Courses={l1Courses}
                  l2Courses={l2Courses}
                  l3Courses={l3Courses}
                  electiveGroups={electiveGroups}
                  selectedL2Codes={selectedL2Codes}
                  selectedElectiveCodes={selectedElectiveCodes}
                  onToggleL2={toggleL2}
                  onToggleElective={toggleElective}
                  onEvaluate={() => void runEvaluation(selectedL2Codes, selectedElectiveCodes)}
                  onPassedAll={() => {
                    setSelectedL2Codes([]);
                    void runEvaluation([], selectedElectiveCodes);
                  }}
                  onClear={clearSelections}
                  evalLoading={evalLoading}
                  creditLimitForFullL3={creditLimitForFullL3}
                />
              </div>
              <div className="min-w-0 lg:sticky lg:top-28 lg:self-start">
                <EvaluationPanel
                  t={t}
                  lang={preferredLanguage}
                  evaluation={evaluation}
                  loading={evalLoading}
                  error={evalError}
                  creditLimitForFullL3={creditLimitForFullL3}
                  onReevaluate={() => void runEvaluation(selectedL2Codes, selectedElectiveCodes)}
                />
              </div>
            </div>
          </section>
        </main>

        <footer className="border-t border-white/10 bg-navy-950 text-white/60">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>{t.footer}</p>
            <p className="flex shrink-0 items-center gap-1.5 text-emerald-300/80">
              <IconShield />
              {t.privacy}
            </p>
          </div>
        </footer>
      </div>

      <PrintChecklist
        t={t}
        lang={preferredLanguage}
        academicYear={academicYear}
        section={section}
        selectedL2={selectedL2Courses}
        selectedElectives={selectedElectiveCourses}
        evaluation={evaluation}
        generatedAt={printDate}
      />
    </>
  );
}
