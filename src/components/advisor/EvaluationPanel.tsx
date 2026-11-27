import type { ReactNode } from "react";
import type { Dict } from "./i18n";
import type { EvaluationResult, EvaluationStatus, Lang } from "./types";
import { toApiLang } from "./utils";
import { IconAlert, IconCheck, IconFile, IconRefresh } from "./icons";

export const STATUS_STYLES: Record<EvaluationStatus, { badge: string; dot: string; panel: string }> = {
  ELIGIBLE_FULL_L3: {
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-600/25",
    dot: "bg-emerald-500",
    panel: "border-emerald-200 bg-emerald-50/60",
  },
  ELIGIBLE_FULL_L3_WITH_L2: {
    badge: "bg-royal-50 text-royal-700 ring-royal-600/25",
    dot: "bg-royal-500",
    panel: "border-royal-100 bg-royal-50/70",
  },
  TRANSCRIPT_REVIEW_REQUIRED: {
    badge: "bg-gold-50 text-gold-600 ring-gold-500/35",
    dot: "bg-gold-500",
    panel: "border-gold-100 bg-gold-50/70",
  },
  UNDETERMINED: {
    badge: "bg-slate-100 text-slate-700 ring-slate-400/30",
    dot: "bg-slate-400",
    panel: "border-slate-200 bg-slate-50",
  },
};

export function StatusBadge({ status, t, size = "md" }: { status: EvaluationStatus; t: Dict; size?: "sm" | "md" }) {
  const s = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full font-semibold ring-1 ring-inset ${s.badge} ${
        size === "sm" ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm"
      }`}
    >
      <span className={`size-2 rounded-full ${s.dot}`} aria-hidden="true" />
      {t.status[status]}
      <span className="sr-only">({status})</span>
    </span>
  );
}

export function CreditMeter({
  credits,
  limit,
  t,
  compact = false,
}: {
  credits: number;
  limit: number;
  t: Dict;
  compact?: boolean;
}) {
  const over = credits > limit;
  const pct = Math.min(100, (credits / Math.max(limit, 1)) * 100);
  const bar = over ? "bg-gold-500" : credits === 0 ? "bg-emerald-500" : "bg-royal-600";
  const note = credits === 0 ? t.planner.meterNone : over ? t.planner.meterAbove : t.planner.meterWithin;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t.planner.meterLabel}</span>
        <span className={`font-mono text-sm font-bold ${over ? "text-gold-600" : "text-navy-900"}`}>
          {credits} / {limit} {t.planner.cr}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ivory-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={credits}
        aria-label={t.planner.meterLabel}
      >
        <div className={`h-full rounded-full transition-all duration-500 ${bar}`} style={{ width: `${over ? 100 : pct}%` }} />
      </div>
      {!compact && <p className={`mt-1.5 text-xs ${over ? "text-gold-600" : "text-slate-500"}`}>{note}</p>}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{children}</h4>;
}

interface EvaluationPanelProps {
  t: Dict;
  lang: Lang;
  evaluation: EvaluationResult | null;
  loading: boolean;
  error: string | null;
  creditLimitForFullL3: number;
  onReevaluate: () => void;
}

export default function EvaluationPanel({
  t,
  lang,
  evaluation,
  loading,
  error,
  creditLimitForFullL3,
  onReevaluate,
}: EvaluationPanelProps) {
  return (
    <section
      id="evaluation"
      aria-labelledby="evaluation-title"
      aria-busy={loading}
      className="min-w-0 scroll-mt-32 overflow-hidden rounded-2xl border border-line bg-white shadow-sm sm:scroll-mt-28"
    >
      <header className="flex items-center justify-between gap-3 border-b border-line bg-navy-900 px-5 py-3.5 text-white">
        <h3 id="evaluation-title" className="text-sm font-semibold tracking-wide">
          {t.evalPanel.title}
        </h3>
        <button
          type="button"
          onClick={onReevaluate}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white ring-1 ring-white/20 transition hover:bg-white/20 disabled:opacity-50"
        >
          <IconRefresh className={loading ? "animate-spin" : ""} />
          {t.evalPanel.reevaluate}
        </button>
      </header>

      <div className="space-y-5 p-5">
        {error && (
          <div role="alert" className="flex gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <IconAlert className="mt-0.5 shrink-0 text-base" />
            <p className="whitespace-pre-wrap">{error}</p>
          </div>
        )}

        {loading && !evaluation && (
          <div className="space-y-3" aria-hidden="true">
            <div className="h-7 w-2/3 animate-pulse rounded-full bg-ivory-200" />
            <div className="h-2 w-full animate-pulse rounded-full bg-ivory-200" />
            <div className="h-16 w-full animate-pulse rounded-xl bg-ivory-200" />
          </div>
        )}

        {!evaluation && !loading && !error && (
          <p className="rounded-xl border border-dashed border-line bg-ivory px-4 py-6 text-center text-sm text-slate-500">
            {t.evalPanel.empty}
          </p>
        )}

        {evaluation && (
          <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`}>
            <div className={`rounded-xl border p-4 ${STATUS_STYLES[evaluation.status].panel}`}>
              <StatusBadge status={evaluation.status} t={t} />
              <div className="mt-4">
                <CreditMeter
                  credits={evaluation.outstandingL2Credits}
                  limit={evaluation.creditLimitForFullL3 || creditLimitForFullL3}
                  t={t}
                />
              </div>
            </div>

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <div className="rounded-xl border border-line bg-ivory p-3">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t.evalPanel.form}</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {evaluation.recommendedForm ? (
                    <>
                      {t.form[evaluation.recommendedForm]}{" "}
                      <span className="font-mono text-xs text-slate-500">({evaluation.recommendedForm})</span>
                    </>
                  ) : (
                    <span className="text-slate-500">{t.evalPanel.noForm}</span>
                  )}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-ivory p-3">
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t.evalPanel.formFile}</dt>
                <dd className="mt-1 flex items-start gap-1.5 text-sm text-navy-900">
                  {evaluation.formSource ? (
                    <>
                      <IconFile className="mt-0.5 shrink-0 text-gold-600" />
                      <span className="break-all">{evaluation.formSource.name}</span>
                    </>
                  ) : (
                    <span className="text-slate-500">{t.evalPanel.noForm}</span>
                  )}
                </dd>
              </div>
            </dl>

            {evaluation.outstandingL2Courses.length > 0 && (
              <div>
                <SectionLabel>{t.evalPanel.outstandingCourses}</SectionLabel>
                <ul className="flex flex-wrap gap-1.5">
                  {evaluation.outstandingL2Courses.map((c) => (
                    <li
                      key={c.code}
                      className="rounded-lg border border-line bg-white px-2 py-1 text-xs text-navy-900"
                      title={c.name[toApiLang(lang)]}
                    >
                      <span className="font-mono font-semibold">{c.code}</span>
                      <span className="text-slate-500"> · {c.credits} {t.planner.cr}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.reasons.filter((r) => r.trim().length > 0).length > 0 && (
              <div>
                <SectionLabel>{t.evalPanel.reasons}</SectionLabel>
                <ul className="space-y-1.5">
                  {evaluation.reasons
                    .filter((r) => r.trim().length > 0)
                    .map((r, i) => (
                      <li
                        key={i}
                        dir="auto"
                        className="flex items-start gap-2 text-sm leading-relaxed text-slate-700 [unicode-bidi:isolate]"
                      >
                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold-500" aria-hidden="true" />
                        <span className="min-w-0 flex-1">{r}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}

            {evaluation.electiveChecks.length > 0 && (
              <div>
                <SectionLabel>{t.evalPanel.electiveChecks}</SectionLabel>
                <ul className="space-y-2">
                  {evaluation.electiveChecks.map((check, i) => (
                    <li
                      key={`${check.semester}-${i}`}
                      className={`rounded-xl border p-3 text-sm ${
                        check.isValid ? "border-emerald-200 bg-emerald-50/50" : "border-gold-100 bg-gold-50/60"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-navy-900">
                          {t.evalPanel.semester(check.semester)}{" "}
                          <span className="font-normal text-slate-500">· {t.evalPanel.required(check.requiredCount)}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            check.isValid ? "bg-emerald-100 text-emerald-800" : "bg-gold-100 text-gold-600"
                          }`}
                        >
                          {check.isValid ? <IconCheck /> : <IconAlert />}
                          {check.isValid ? t.evalPanel.valid : t.evalPanel.invalid}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {t.evalPanel.selected}:{" "}
                        <span className="font-mono">
                          {check.selectedCodes.length ? check.selectedCodes.join(", ") : t.evalPanel.none}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{check.message}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.notOfferedSelectedCourses.length > 0 && (
              <div>
                <SectionLabel>{t.evalPanel.notOffered}</SectionLabel>
                <ul className="flex flex-wrap gap-1.5">
                  {evaluation.notOfferedSelectedCourses.map((c) => (
                    <li key={c.code} className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-800 ring-1 ring-red-200">
                      <span className="font-mono font-semibold">{c.code}</span> · {c.name[toApiLang(lang)]}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.unknownCourseCodes.length > 0 && (
              <div>
                <SectionLabel>{t.evalPanel.unknown}</SectionLabel>
                <p className="font-mono text-sm text-red-700">{evaluation.unknownCourseCodes.join(", ")}</p>
              </div>
            )}

            {evaluation.sources.length > 0 && (
              <div className="border-t border-line pt-4">
                <SectionLabel>{t.evalPanel.sources}</SectionLabel>
                <ul className="space-y-1.5">
                  {evaluation.sources.map((s) => (
                    <li key={s.id} className="flex items-start gap-2 text-xs text-slate-600">
                      <IconFile className="mt-0.5 shrink-0 text-slate-400" />
                      <span className="break-all">
                        {s.name} <span className="font-mono text-slate-400">[{s.id}]</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
