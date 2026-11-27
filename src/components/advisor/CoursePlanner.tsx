"use client";

import type { ReactNode } from "react";
import type { Dict } from "./i18n";
import type { Course, ElectiveGroup, Lang, Year } from "./types";
import { toApiLang } from "./utils";
import { CreditMeter } from "./EvaluationPanel";
import { IconCheck } from "./icons";

const YEARS: Year[] = ["L1", "L2", "L3"];

function sumCredits(courses: Course[]) {
  return courses.reduce((s, c) => s + c.credits, 0);
}

function CodeTag({ code }: { code: string }) {
  return (
    <span className="inline-flex min-w-[64px] justify-center rounded-md bg-navy-900/[0.06] px-2 py-0.5 font-mono text-xs font-semibold text-navy-900">
      {code}
    </span>
  );
}

function CreditTag({ credits, t }: { credits: number; t: Dict }) {
  return (
    <span className="shrink-0 font-mono text-xs font-semibold text-slate-600">
      {credits} {t.planner.cr}
    </span>
  );
}

function computeElectiveSummary(courses: Course[], groups: ElectiveGroup[]) {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  let chooseCount = 0;
  let elecCredits = 0;
  for (const g of groups) {
    chooseCount += g.choose;
    const sample = g.offered_codes.map((code) => byCode.get(code)).find(Boolean);
    if (sample) {
      elecCredits += sample.credits * g.choose;
    }
  }
  return { chooseCount, elecCredits };
}

function SemesterCard({
  title,
  total,
  badgeText,
  t,
  children,
  accent = "royal",
}: {
  title: string;
  total?: number;
  badgeText?: string;
  t: Dict;
  children: ReactNode;
  accent?: "royal" | "gold";
}) {
  const label = badgeText ?? (total !== undefined ? t.planner.credits(total) : undefined);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 ${
          accent === "gold" ? "bg-gold-50" : "bg-royal-50/70"
        }`}
      >
        <h4 className="text-sm font-semibold text-navy-900">{title}</h4>
        {label && (
          <span className="rounded-full bg-navy-900 px-2.5 py-0.5 text-xs font-semibold text-white">
            {label}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/* ---------------- L1 ---------------- */

function L1View({ courses, lang, t }: { courses: Course[]; lang: Lang; t: Dict }) {
  const semesters = Array.from(new Set(courses.map((c) => c.semester))).sort((a, b) => a - b);
  return (
    <div>
      <p className="mb-4 text-sm text-slate-600">{t.planner.l1Intro}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {semesters.map((sem) => {
          const list = courses.filter((c) => c.semester === sem);
          return (
            <SemesterCard key={sem} title={t.planner.semester(sem)} total={sumCredits(list)} t={t}>
              <ul className="divide-y divide-line">
                {list.map((c) => (
                  <li key={c.code} className="flex items-center gap-3 px-4 py-2.5">
                    <CodeTag code={c.code} />
                    <span className="min-w-0 flex-1 text-sm text-slate-800">{c.name[toApiLang(lang)]}</span>
                    <CreditTag credits={c.credits} t={t} />
                  </li>
                ))}
              </ul>
            </SemesterCard>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- L2 outstanding picker ---------------- */

interface L2PickerProps {
  courses: Course[];
  selected: string[];
  onToggle: (code: string) => void;
  lang: Lang;
  t: Dict;
}

interface L2FullPickerProps extends L2PickerProps {
  electiveGroups: ElectiveGroup[];
}

function L2FullPicker({ courses, electiveGroups, selected, onToggle, lang, t }: L2FullPickerProps) {
  const semesters = Array.from(new Set(courses.map((c) => c.semester))).sort((a, b) => a - b);

  const renderCourseRow = (c: Course) => {
    const checked = selected.includes(c.code);
    return (
      <li key={c.code}>
        <label
          className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 transition ${
            checked ? "bg-gold-50" : "hover:bg-ivory"
          }`}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(c.code)}
            className="size-4 shrink-0 accent-gold-500"
            aria-label={`${t.planner.owe}: ${c.code} ${c.name[toApiLang(lang)]}`}
          />
          <CodeTag code={c.code} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-slate-800">{c.name[toApiLang(lang)]}</span>
            <span className="mt-0.5 flex flex-wrap gap-1">
              {!c.required && (
                <span className="rounded bg-royal-50 px-1.5 text-[10px] font-semibold uppercase text-royal-700">
                  {t.planner.elective}
                </span>
              )}
              {!c.offered && (
                <span className="rounded bg-slate-100 px-1.5 text-[10px] font-semibold uppercase text-slate-500">
                  {t.planner.notOffered}
                </span>
              )}
            </span>
          </span>
          <CreditTag credits={c.credits} t={t} />
        </label>
      </li>
    );
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {semesters.map((sem) => {
        const list = courses.filter((c) => c.semester === sem);
        const requiredCourses = list.filter((c) => c.required);
        const electiveCourses = list.filter((c) => !c.required);
        const semGroups = electiveGroups.filter((g) => g.semester === sem);
        const reqCredits = sumCredits(requiredCourses);
        const { chooseCount, elecCredits } = computeElectiveSummary(list, semGroups);
        const totalCredits = reqCredits + elecCredits;
        const badgeText =
          elecCredits > 0
            ? t.planner.creditsBreakdown(totalCredits, reqCredits, elecCredits)
            : t.planner.credits(reqCredits);

        return (
          <SemesterCard key={sem} title={t.planner.semester(sem)} badgeText={badgeText} t={t}>
            {/* Section A — Required Courses */}
            <div className="flex items-center justify-between gap-2 border-b border-line/80 bg-ivory/70 px-4 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-navy-800">
                {t.planner.requiredSection}
              </span>
              <span className="rounded-full bg-navy-900/10 px-2 py-0.5 text-[11px] font-semibold text-navy-900">
                {t.planner.credits(reqCredits)}
              </span>
            </div>
            <ul className="divide-y divide-line">{requiredCourses.map(renderCourseRow)}</ul>

            {/* Section B — Elective Courses */}
            {electiveCourses.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200/90 bg-royal-50/50 px-4 py-2">
                  <span className="text-[11px] font-bold tracking-wide text-royal-700">
                    {chooseCount > 0 && elecCredits > 0
                      ? t.planner.electiveSection(chooseCount, elecCredits, totalCredits)
                      : t.planner.electivesTitle}
                  </span>
                </div>
                <ul className="divide-y divide-line">{electiveCourses.map(renderCourseRow)}</ul>
              </>
            )}
          </SemesterCard>
        );
      })}
    </div>
  );
}

function L2CompactPicker({ courses, selected, onToggle, lang, t }: L2PickerProps) {
  return (
    <div>
      <p className="mb-2 text-xs text-slate-500">{t.planner.outstandingCompactHint}</p>
      <div className="flex flex-wrap gap-1.5">
        {courses
          .filter((c) => c.offered || selected.includes(c.code))
          .map((c) => {
            const on = selected.includes(c.code);
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => onToggle(c.code)}
                aria-pressed={on}
                title={c.name[toApiLang(lang)]}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${
                  on
                    ? "border-gold-500 bg-gold-100 font-semibold text-navy-900"
                    : "border-line bg-white text-slate-600 hover:border-gold-400"
                }`}
              >
                {on && <IconCheck className="text-gold-600" />}
                <span className="font-mono">{c.code}</span>
                <span className="text-slate-400">{c.credits}</span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

/* ---------------- L3 ---------------- */

interface ElectivePickerProps {
  groups: ElectiveGroup[];
  l3Courses: Course[];
  selected: string[];
  onToggle: (code: string, group: ElectiveGroup) => void;
  lang: Lang;
  t: Dict;
}

function ElectivePicker({ groups, l3Courses, selected, onToggle, lang, t }: ElectivePickerProps) {
  const byCode = new Map(l3Courses.map((c) => [c.code, c]));
  const offeredCodes = new Set(groups.flatMap((g) => g.offered_codes));
  const notOffered = l3Courses.filter((c) => !c.required && !c.offered && !offeredCodes.has(c.code));

  return (
    <div className="space-y-3">
      {groups.map((g, gi) => {
        const count = g.offered_codes.filter((c) => selected.includes(c)).length;
        const full = count >= g.choose;
        const complete = count === g.choose;
        return (
          <div key={`${g.semester}-${gi}`} className="rounded-xl border border-line bg-white p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-navy-900">{t.planner.semester(g.semester)}</span>
                <span className="rounded-full bg-navy-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {t.planner.choose(g.choose)}
                </span>
                {g.offered_codes.length === 1 && (
                  <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[11px] font-semibold text-gold-600">
                    {t.planner.onlyChoice}
                  </span>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  complete ? "text-emerald-700" : "text-slate-500"
                }`}
              >
                {complete && <IconCheck />}
                {t.planner.selectedOf(count, g.choose)}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.offered_codes.map((code) => {
                const c = byCode.get(code);
                const on = selected.includes(code);
                const disabled = !on && full && g.choose > 1;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onToggle(code, g)}
                    disabled={disabled}
                    aria-pressed={on}
                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-start transition ${
                      on
                        ? "border-royal-500 bg-royal-50 ring-1 ring-royal-500"
                        : "border-line bg-ivory/50 hover:border-royal-500/50 hover:bg-white"
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    <span
                      className={`mt-0.5 grid size-4 shrink-0 place-items-center border ${
                        g.choose === 1 ? "rounded-full" : "rounded"
                      } ${on ? "border-royal-600 bg-royal-600 text-white" : "border-slate-300 bg-white"}`}
                      aria-hidden="true"
                    >
                      {on && <IconCheck className="text-[10px]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-navy-900">{code}</span>
                        {c && <CreditTag credits={c.credits} t={t} />}
                      </span>
                      <span className="mt-0.5 block text-sm leading-snug text-slate-700">{c ? c.name[toApiLang(lang)] : code}</span>
                      {c?.teaching_language && (
                        <span className="mt-1 inline-block rounded bg-white px-1.5 text-[10px] font-semibold uppercase text-slate-500 ring-1 ring-line">
                          {c.teaching_language}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {g.credit_options && g.credit_options.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                {t.planner.creditOptions}:{" "}
                {g.credit_options.map((o) => `${o.course_count} × ${o.credits_per_course} ${t.planner.cr}`).join(" · ")}
              </p>
            )}
          </div>
        );
      })}

      {notOffered.length > 0 && (
        <details className="rounded-xl border border-dashed border-line bg-ivory/60 p-3.5">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t.planner.notOfferedTitle} ({notOffered.length})
          </summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {notOffered.map((c) => (
              <li key={c.code} className="text-xs text-slate-500 line-through decoration-slate-300">
                <span className="font-mono">{c.code}</span> · {c.name[toApiLang(lang)]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function L3CoreView({
  courses,
  electiveGroups,
  lang,
  t,
}: {
  courses: Course[];
  electiveGroups: ElectiveGroup[];
  lang: Lang;
  t: Dict;
}) {
  const semesters = Array.from(new Set(courses.map((c) => c.semester))).sort((a, b) => a - b);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {semesters.map((sem) => {
        const list = courses.filter((c) => c.semester === sem);
        const requiredCourses = list.filter((c) => c.required);
        const electiveCourses = list.filter((c) => !c.required);
        const semGroups = electiveGroups.filter((g) => g.semester === sem);
        const reqCredits = sumCredits(requiredCourses);
        const { chooseCount, elecCredits } = computeElectiveSummary(list, semGroups);
        const totalCredits = reqCredits + elecCredits;
        const badgeText =
          elecCredits > 0
            ? t.planner.creditsBreakdown(totalCredits, reqCredits, elecCredits)
            : t.planner.credits(reqCredits);

        return (
          <SemesterCard key={sem} title={t.planner.semester(sem)} badgeText={badgeText} t={t} accent="gold">
            {/* Section A — Required Courses */}
            <div className="flex items-center justify-between gap-2 border-b border-line/80 bg-ivory/70 px-4 py-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-navy-800">
                {t.planner.requiredSection}
              </span>
              <span className="rounded-full bg-navy-900/10 px-2 py-0.5 text-[11px] font-semibold text-navy-900">
                {t.planner.credits(reqCredits)}
              </span>
            </div>
            <ul className="divide-y divide-line">
              {requiredCourses.map((c) => (
                <li key={c.code} className="flex items-center gap-3 px-4 py-2">
                  <CodeTag code={c.code} />
                  <span className="min-w-0 flex-1 text-sm text-slate-800">{c.name[toApiLang(lang)]}</span>
                  <CreditTag credits={c.credits} t={t} />
                </li>
              ))}
            </ul>

            {/* Section B — Elective Courses */}
            {electiveCourses.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200/90 bg-royal-50/50 px-4 py-2">
                  <span className="text-[11px] font-bold tracking-wide text-royal-700">
                    {chooseCount > 0 && elecCredits > 0
                      ? t.planner.electiveSection(chooseCount, elecCredits, totalCredits)
                      : t.planner.electivesTitle}
                  </span>
                </div>
                <ul className="divide-y divide-line">
                  {electiveCourses.map((c) => (
                    <li key={c.code} className="flex items-center gap-3 px-4 py-2">
                      <CodeTag code={c.code} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-slate-800">{c.name[toApiLang(lang)]}</span>
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          <span className="rounded bg-royal-50 px-1.5 text-[10px] font-semibold uppercase text-royal-700">
                            {t.planner.elective}
                          </span>
                          {!c.offered && (
                            <span className="rounded bg-slate-100 px-1.5 text-[10px] font-semibold uppercase text-slate-500">
                              {t.planner.notOffered}
                            </span>
                          )}
                          {c.teaching_language && (
                            <span className="rounded bg-white px-1.5 text-[10px] font-semibold uppercase text-slate-500 ring-1 ring-line">
                              {c.teaching_language}
                            </span>
                          )}
                        </span>
                      </span>
                      <CreditTag credits={c.credits} t={t} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SemesterCard>
        );
      })}
    </div>
  );
}

/* ---------------- Planner shell ---------------- */

interface CoursePlannerProps {
  t: Dict;
  lang: Lang;
  activeYear: Year;
  onYearChange: (y: Year) => void;
  l1Courses: Course[];
  l2Courses: Course[];
  l3Courses: Course[];
  electiveGroups: ElectiveGroup[];
  selectedL2Codes: string[];
  selectedElectiveCodes: string[];
  onToggleL2: (code: string) => void;
  onToggleElective: (code: string, group: ElectiveGroup) => void;
  onEvaluate: () => void;
  onPassedAll: () => void;
  onClear: () => void;
  evalLoading: boolean;
  creditLimitForFullL3: number;
}

export default function CoursePlanner(props: CoursePlannerProps) {
  const {
    t,
    lang,
    activeYear,
    onYearChange,
    l1Courses,
    l2Courses,
    l3Courses,
    electiveGroups,
    selectedL2Codes,
    selectedElectiveCodes,
    onToggleL2,
    onToggleElective,
    onEvaluate,
    onPassedAll,
    onClear,
    evalLoading,
    creditLimitForFullL3,
  } = props;

  const selectedCredits = sumCredits(l2Courses.filter((c) => selectedL2Codes.includes(c.code)));
  const l3Groups = electiveGroups.filter((g) => g.semester === 5 || g.semester === 6);

  const controls = (
    <div className="rounded-xl border border-line bg-ivory p-4">
      <CreditMeter credits={selectedCredits} limit={creditLimitForFullL3} t={t} />
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onEvaluate}
          disabled={evalLoading}
          className="inline-flex items-center gap-2 rounded-lg bg-royal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-royal-700 disabled:opacity-60"
        >
          {evalLoading && <span className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
          {evalLoading ? t.planner.evaluating : t.planner.evaluate}
        </button>
        <button
          type="button"
          onClick={onPassedAll}
          disabled={evalLoading}
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
        >
          {t.planner.passedAll}
        </button>
        <button
          type="button"
          onClick={onClear}
          disabled={selectedL2Codes.length === 0 && selectedElectiveCodes.length === 0}
          className="rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium text-slate-600 transition hover:bg-ivory-200 disabled:opacity-50"
        >
          {t.planner.clear}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-w-0 rounded-2xl border border-line bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 id="planner-title" className="text-lg font-bold text-navy-900 sm:text-2xl">
            {t.planner.title}
          </h2>
          <p className="mt-1 text-sm text-slate-500">{t.planner.subtitle}</p>
        </div>
        <div
          role="tablist"
          aria-label={t.planner.yearLabel}
          className="grid w-full grid-cols-3 gap-1 rounded-xl bg-ivory-200 p-1 sm:w-auto"
        >
          {YEARS.map((y) => {
            const active = y === activeYear;
            return (
              <button
                key={y}
                type="button"
                role="tab"
                id={`tab-${y}`}
                aria-selected={active}
                aria-controls={`panel-${y}`}
                onClick={() => onYearChange(y)}
                className={`min-h-10 rounded-lg px-3 py-2 text-sm font-bold transition sm:px-7 ${
                  active ? "bg-navy-900 text-white shadow-sm" : "text-navy-800 hover:bg-white/70"
                }`}
              >
                {y}
              </button>
            );
          })}
        </div>
      </div>

      <div id={`panel-${activeYear}`} role="tabpanel" aria-labelledby={`tab-${activeYear}`} className="mt-6">
        {activeYear === "L1" && <L1View courses={l1Courses} lang={lang} t={t} />}

        {activeYear === "L2" && (
          <div className="space-y-5">
            <p className="text-sm text-slate-600">{t.planner.l2Intro}</p>
            {controls}
            <L2FullPicker
              courses={l2Courses}
              electiveGroups={electiveGroups}
              selected={selectedL2Codes}
              onToggle={onToggleL2}
              lang={lang}
              t={t}
            />
            <div>
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-navy-800">{t.planner.electivesTitle}</h3>
              <ElectivePicker
                groups={l3Groups}
                l3Courses={l3Courses}
                selected={selectedElectiveCodes}
                onToggle={onToggleElective}
                lang={lang}
                t={t}
              />
            </div>
          </div>
        )}

        {activeYear === "L3" && (
          <div className="space-y-5">
            <p className="text-sm text-slate-600">{t.planner.l3Intro}</p>
            <L3CoreView courses={l3Courses} electiveGroups={electiveGroups} lang={lang} t={t} />
            <div>
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-navy-800">{t.planner.electivesTitle}</h3>
              <ElectivePicker
                groups={l3Groups}
                l3Courses={l3Courses}
                selected={selectedElectiveCodes}
                onToggle={onToggleElective}
                lang={lang}
                t={t}
              />
            </div>
            <div className="rounded-xl border border-line bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-navy-800">{t.planner.outstandingTitle}</h3>
              <L2CompactPicker courses={l2Courses} selected={selectedL2Codes} onToggle={onToggleL2} lang={lang} t={t} />
            </div>
            {controls}
          </div>
        )}
      </div>
    </div>
  );
}
