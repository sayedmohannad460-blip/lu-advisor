"use client";

import Image from "next/image";
import { isValidElement, useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Dict } from "./i18n";
import type { ChatMessage } from "./types";
import { MAX_MESSAGE_LENGTH, hasArabic, textDir } from "./utils";
import { IconAlert, IconFile, IconSend, IconTrash } from "./icons";

const SOURCE_HEADER_RE =
  /^\s*(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2})?\s*(?:official\s+sources?|sources?\s+officielles?|sources?|المصادر(?:\s+الرسمية)?|المصدر(?:\s+الرسمي)?)\s*(?:\*{1,2}|_{1,2})?\s*[:：]\s*(.*)$/i;

function cleanSourceToken(token: string): string {
  return token
    .replace(/^[-*•–—]\s*/, "")
    .replace(/^`+|`+$/g, "")
    .replace(/^\*{1,2}|\*{1,2}$/g, "")
    .replace(/[.;،]+$/, "")
    .trim();
}

function formatShortSourceLabel(raw: string): { shortLabel: string; fullLabel: string } {
  const fullLabel = raw.trim();
  const lower = fullLabel.toLowerCase();
  if (lower.includes("fiche") && lower.includes("l2_l3")) {
    if (lower.includes("eng") || lower.includes("(en)")) {
      return { shortLabel: "Fiche L2/L3 (EN)", fullLabel };
    }
    if (lower.includes("fr")) {
      return { shortLabel: "Fiche L2/L3 (FR)", fullLabel };
    }
  }
  if (lower.includes("fiche") && lower.includes("l3")) {
    if (lower.includes("eng") || lower.includes("(en)")) {
      return { shortLabel: "Fiche L3 (EN)", fullLabel };
    }
    if (lower.includes("fr")) {
      return { shortLabel: "Fiche L3 (FR)", fullLabel };
    }
  }
  if (lower.includes("wa0051") || lower.includes("transcript")) {
    return { shortLabel: "Transcripts WA0051–54", fullLabel };
  }
  return { shortLabel: fullLabel, fullLabel };
}

/** Splits trailing source citations from an assistant reply so they render as compact chips. */
function splitAssistantSources(content: string): { body: string; sources: string[] } {
  const lines = content.trimEnd().split(/\r?\n/);
  let headerIdx = -1;
  let inlineTail = "";

  // Look near the end of the message (last 10 non-empty lines) for a Sources header
  const searchStart = Math.max(0, lines.length - 12);
  for (let i = lines.length - 1; i >= searchStart; i--) {
    const match = lines[i].match(SOURCE_HEADER_RE);
    if (match) {
      headerIdx = i;
      inlineTail = match[1] ?? "";
      break;
    }
  }

  if (headerIdx === -1) {
    return { body: content, sources: [] };
  }

  const tailLines = lines.slice(headerIdx + 1).filter((l) => l.trim().length > 0);
  // Guard: if there are long non-bullet paragraphs after the header, don't strip them
  const looksLikeSourceList = tailLines.every(
    (l) => /^\s*[-*•–—\d.]/.test(l) || l.trim().length <= 120
  );
  if (!looksLikeSourceList) {
    return { body: content, sources: [] };
  }

  const rawItems: string[] = [];
  if (inlineTail.trim()) {
    rawItems.push(...inlineTail.split(/\s*(?:·|\||;|،|,)\s*/));
  }
  for (const line of tailLines) {
    rawItems.push(...line.split(/\s*(?:·|\||;)\s*/));
  }

  const sources = Array.from(
    new Set(rawItems.map(cleanSourceToken).filter((s) => s.length >= 3))
  );

  if (sources.length === 0) {
    return { body: content, sources: [] };
  }

  const body = lines.slice(0, headerIdx).join("\n").trimEnd();
  return { body: body || content, sources };
}

function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return nodeText(node.props.children);
  }
  return "";
}

const MARKDOWN_COMPONENTS: Components = {
  table: ({ children }) => (
    <div className="my-2 w-full max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white [-webkit-overflow-scrolling:touch]">
      <table className="min-w-full border-collapse text-xs sm:text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="even:bg-ivory/60">{children}</tr>,
  th: ({ children }) => {
    const isAr = hasArabic(nodeText(children));
    return (
      <th
        dir={isAr ? "rtl" : "ltr"}
        className="whitespace-nowrap bg-[#0F2544] px-2.5 py-1.5 text-start font-semibold text-white [unicode-bidi:isolate]"
      >
        {children}
      </th>
    );
  },
  td: ({ children }) => {
    const text = nodeText(children).trim();
    const isAr = hasArabic(text);
    const isShortCell = text.length > 0 && text.length <= 14;
    return (
      <td
        dir={isAr ? "auto" : "ltr"}
        className={`border-t border-slate-200 px-2.5 py-1.5 text-start align-top text-slate-800 [unicode-bidi:isolate] ${
          isShortCell ? "whitespace-nowrap" : "min-w-[140px] sm:min-w-[180px]"
        }`}
      >
        {children}
      </td>
    );
  },
  p: ({ children }) => (
    <p dir="auto" className="mb-2 whitespace-pre-wrap [unicode-bidi:isolate] last:mb-0">
      {children}
    </p>
  ),
  span: ({ children }) => (
    <span dir="auto" className="[unicode-bidi:isolate]">
      {children}
    </span>
  ),
  ul: ({ children }) => (
    <ul dir="auto" className="my-2 list-inside list-disc space-y-1.5 px-1 [unicode-bidi:isolate]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol dir="auto" className="my-2 list-inside list-decimal space-y-1.5 px-1 [unicode-bidi:isolate]">
      {children}
    </ol>
  ),
  li: ({ children }) => {
    if (!nodeText(children).trim()) return null;
    return (
      <li dir="auto" className="leading-relaxed [unicode-bidi:isolate] [&>p]:inline">
        {children}
      </li>
    );
  },
  strong: ({ children }) => <strong className="font-semibold text-navy-900">{children}</strong>,
  h1: ({ children }) => (
    <h3 dir="auto" className="mb-2 mt-3 text-base font-bold text-navy-900 [unicode-bidi:isolate] first:mt-0">
      {children}
    </h3>
  ),
  h2: ({ children }) => (
    <h3 dir="auto" className="mb-2 mt-3 text-base font-bold text-navy-900 [unicode-bidi:isolate] first:mt-0">
      {children}
    </h3>
  ),
  h3: ({ children }) => (
    <h4 dir="auto" className="mb-1.5 mt-2.5 text-sm font-bold text-navy-900 [unicode-bidi:isolate] first:mt-0">
      {children}
    </h4>
  ),
  h4: ({ children }) => (
    <h4 dir="auto" className="mb-1 mt-2 text-sm font-semibold text-navy-900 [unicode-bidi:isolate] first:mt-0">
      {children}
    </h4>
  ),
  code: ({ children }) => (
    <code
      dir="ltr"
      className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-800 [unicode-bidi:isolate]"
    >
      {children}
    </code>
  ),
  hr: () => <hr className="my-3 border-line" />,
};

interface ChatPanelProps {
  t: Dict;
  messages: ChatMessage[];
  loading: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => void;
  onClear: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  quickPrompts: string[];
  contextNote: string;
  contextConfirmed: boolean;
}

export default function ChatPanel({
  t,
  messages,
  loading,
  draft,
  onDraftChange,
  onSend,
  onClear,
  inputRef,
  quickPrompts,
  contextNote,
  contextConfirmed,
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, loading]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSend(draft);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSend(draft);
    }
  };

  const tooLong = draft.length > MAX_MESSAGE_LENGTH;

  return (
    <section
      aria-labelledby="chat-title"
      className="flex h-[480px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-md sm:h-[640px] lg:h-[700px]"
    >
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-linear-to-r from-navy-900 to-navy-800 px-3.5 py-3 text-white sm:gap-3 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#FAF8F4] p-0.5 ring-1 ring-gold-400/50 sm:h-10 sm:w-10">
            <Image
              src="/lu-ai-logo.webp"
              alt="LU CS Academic Advisor"
              width={40}
              height={40}
              className="h-full w-full rounded-full object-contain"
            />
          </span>
          <div className="min-w-0">
            <h2 id="chat-title" className="truncate text-sm font-semibold sm:text-lg">
              {t.chat.title}
            </h2>
            <p className="flex items-center gap-2 text-xs text-white/70">
              <span className="relative flex size-2 shrink-0">
                <span
                  className={`absolute inline-flex size-full rounded-full ${loading ? "animate-ping bg-gold-400" : "bg-emerald-400"} opacity-75`}
                />
                <span className={`relative inline-flex size-2 rounded-full ${loading ? "bg-gold-400" : "bg-emerald-400"}`} />
              </span>
              <span aria-live="polite">{loading ? t.chat.thinking : t.chat.online}</span>
              <span className="hidden truncate text-white/50 md:inline">· {t.chat.subtitle}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          disabled={messages.length === 0 || loading}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium ring-1 ring-white/20 transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3"
        >
          <IconTrash />
          {t.chat.clear}
        </button>
      </header>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="chat-scroll min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#F3F1EC] px-3.5 py-4 sm:px-6 sm:py-5"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length === 0 && !loading && (
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-slate-200/80 bg-[#FAF8F4] p-1 shadow-sm">
              <Image
                src="/lu-ai-logo.webp"
                alt=""
                width={64}
                height={64}
                className="h-full w-full rounded-full object-contain"
              />
            </span>
            <h3 className="mt-4 text-lg font-semibold text-navy-900">{t.chat.emptyTitle}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{t.chat.emptyBody}</p>
          </div>
        )}

        {messages.map((m) => {
          const dir = textDir(m.content);
          if (m.role === "user") {
            return (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-[75%]">
                  <p className="mb-1 text-end text-[11px] font-medium uppercase tracking-wide text-slate-400">{t.chat.you}</p>
                  <div
                    dir={dir}
                    className={`whitespace-pre-wrap break-words rounded-2xl rounded-ee-md bg-[#0F2544] px-4 py-2.5 text-[15px] leading-relaxed text-white shadow-sm ${
                      dir === "rtl" ? "font-arabic text-right" : ""
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              </div>
            );
          }
          if (m.role === "error") {
            return (
              <div key={m.id} className="flex justify-start" role="alert">
                <div className="flex max-w-[90%] gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:max-w-[80%]">
                  <IconAlert className="mt-0.5 shrink-0 text-base" />
                  <div>
                    <p className="font-semibold">{t.chat.systemError}</p>
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  </div>
                </div>
              </div>
            );
          }
          const { body, sources } = splitAssistantSources(m.content);
          return (
            <div key={m.id} className="flex items-start gap-2.5">
              <span className="mt-5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200/80 bg-[#FAF8F4] p-0.5 shadow-xs">
                <Image
                  src="/lu-ai-logo.webp"
                  alt=""
                  width={32}
                  height={32}
                  className="h-full w-full rounded-full object-contain"
                />
              </span>
              <div className="min-w-0 max-w-[92%] overflow-hidden sm:max-w-[85%]">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">{t.chat.advisor}</p>
                <div
                  dir={dir}
                  className={`overflow-hidden break-words rounded-2xl rounded-ss-md border border-slate-200/90 bg-white px-3.5 py-3 text-[15px] leading-relaxed text-slate-800 shadow-xs sm:px-4 ${
                    dir === "rtl" ? "font-arabic text-right" : ""
                  }`}
                >
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                    {body}
                  </ReactMarkdown>
                  {sources.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-1.5">
                      {sources.map((src) => {
                        const { shortLabel, fullLabel } = formatShortSourceLabel(src);
                        return (
                          <span
                            key={src}
                            title={fullLabel}
                            className="inline-flex max-w-[135px] items-center gap-1 truncate rounded-full border border-slate-200/70 bg-slate-100/80 px-1.5 py-0 text-[9.5px] leading-4 text-slate-500"
                          >
                            <IconFile className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                            <span className="truncate">{shortLabel}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex items-start gap-2.5" aria-label={t.chat.thinking}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200/80 bg-[#FAF8F4] p-0.5 shadow-xs">
              <Image
                src="/lu-ai-logo.webp"
                alt=""
                width={32}
                height={32}
                className="h-full w-full rounded-full object-contain"
              />
            </span>
            <div className="rounded-2xl rounded-ss-md border border-slate-200/90 bg-white px-4 py-3.5 shadow-xs">
              <span className="typing-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-slate-200/80 bg-white px-3.5 pb-3.5 pt-2.5 sm:px-5 sm:pb-4 sm:pt-3">
        <div
          className={`mb-2.5 flex items-start gap-2 rounded-lg px-3 py-2 text-xs sm:mb-3 ${
            contextConfirmed ? "bg-royal-50 text-royal-700" : "bg-gold-50 text-gold-600"
          }`}
        >
          <span
            className={`mt-1 size-1.5 shrink-0 rounded-full ${contextConfirmed ? "bg-royal-500" : "bg-gold-500"}`}
            aria-hidden="true"
          />
          <span className="min-w-0 break-words">{contextNote}</span>
        </div>

        {!messages.some((m) => m.role === "user") && (
          <div className="mb-2.5 sm:mb-3">
            <p className="sr-only">{t.chat.quickLabel}</p>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  dir={textDir(p)}
                  onClick={() => onSend(p)}
                  disabled={loading}
                  className="min-h-8 shrink-0 rounded-full border border-line bg-ivory px-3 py-1.5 text-xs font-medium text-navy-800 transition hover:border-gold-400 hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex items-end gap-2">
          <label htmlFor="advisor-input" className="sr-only">
            {t.chat.placeholder}
          </label>
          <textarea
            id="advisor-input"
            ref={inputRef}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t.chat.placeholder}
            dir={draft ? textDir(draft) : "auto"}
            rows={2}
            aria-invalid={tooLong}
            className="min-h-[48px] min-w-0 flex-1 resize-none rounded-xl border border-line bg-ivory/50 px-3.5 py-2.5 text-base text-navy-900 placeholder:text-slate-400 focus:border-royal-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-royal-500/15 sm:min-h-[52px] sm:px-4 sm:py-3 sm:text-[15px]"
          />
          <button
            type="submit"
            disabled={loading || !draft.trim() || tooLong}
            className="inline-flex h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-2 rounded-xl bg-royal-600 px-3.5 font-semibold text-white shadow-sm transition hover:bg-royal-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-royal-500/30 disabled:cursor-not-allowed disabled:bg-slate-300 sm:h-[52px] sm:px-5"
          >
            <IconSend />
            <span className="hidden sm:inline">{loading ? t.chat.sending : t.chat.send}</span>
            <span className="sr-only sm:hidden">{t.chat.send}</span>
          </button>
        </form>
        <div className="mt-1.5 flex justify-between gap-3 text-[11px] text-slate-400">
          <span className="hidden sm:inline">{t.chat.hint}</span>
          <span className={`ms-auto font-mono ${tooLong ? "font-semibold text-red-600" : ""}`}>
            {draft.length}/{MAX_MESSAGE_LENGTH}
          </span>
        </div>
      </div>
    </section>
  );
}
