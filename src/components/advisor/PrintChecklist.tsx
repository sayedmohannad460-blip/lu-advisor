import type { Dict } from "./i18n";
import type { Course, EvaluationResult, Lang } from "./types";
import { toApiLang } from "./utils";

interface PrintChecklistProps {
  t: Dict;
  lang: Lang;
  academicYear: string;
  section: string;
  selectedL2: Course[];
  selectedElectives: Course[];
  evaluation: EvaluationResult | null;
  generatedAt: string;
}

function CourseTable({ courses, lang, t }: { courses: Course[]; lang: Lang; t: Dict }) {
  if (courses.length === 0) return <p className="text-sm italic">{t.printSheet.none}</p>;
  const total = courses.reduce((s, c) => s + c.credits, 0);
  return (
    <table className="w-full border-collapse text-sm">
      <tbody>
        {courses.map((c) => (
          <tr key={c.code} className="border-b border-slate-300">
            <td className="w-6 py-1 align-top">☐</td>
            <td className="w-24 py-1 font-mono font-semibold">{c.code}</td>
            <td className="py-1">{c.name[toApiLang(lang)]}</td>
            <td className="w-16 py-1 text-right font-mono">
              {c.credits} {t.planner.cr}
            </td>
          </tr>
        ))}
        <tr>
          <td />
          <td colSpan={2} className="py-1 font-semibold">
            {t.planner.total}
          </td>
          <td className="py-1 text-right font-mono font-semibold">
            {total} {t.planner.cr}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Rendered only when printing (see `.print-only` in globals.css). */
export default function PrintChecklist({
  t,
  lang,
  academicYear,
  section,
  selectedL2,
  selectedElectives,
  evaluation,
  generatedAt,
}: PrintChecklistProps) {
  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="print-only text-black" aria-hidden="true">
      <header className="mb-5 border-b-2 border-black pb-3">
        <p className="text-xs uppercase tracking-widest">{t.subtitle}</p>
        <h1 className="mt-1 text-2xl font-bold">
          {t.appTitle} — {t.printSheet.title}
        </h1>
        <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-0.5 text-sm">
          <p>
            <strong>{t.printSheet.year}:</strong> {academicYear}
          </p>
          <p>
            <strong>{t.printSheet.section}:</strong> {section}
          </p>
          <p>
            <strong>{t.printSheet.language}:</strong> {t.langName} ({lang.toUpperCase()})
          </p>
          {generatedAt && (
            <p>
              <strong>{t.printSheet.generated}:</strong> {generatedAt}
            </p>
          )}
        </div>
      </header>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1.5 text-base font-bold">{t.printSheet.l2}</h2>
        <CourseTable courses={selectedL2} lang={lang} t={t} />
      </section>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1.5 text-base font-bold">{t.printSheet.electives}</h2>
        <CourseTable courses={selectedElectives} lang={lang} t={t} />
      </section>

      <section className="mb-5 break-inside-avoid rounded border border-black p-3">
        <h2 className="mb-2 text-base font-bold">{t.printSheet.result}</h2>
        {evaluation ? (
          <div className="space-y-2 text-sm">
            <p>
              <strong>{t.printSheet.status}:</strong> {t.status[evaluation.status]} ({evaluation.status})
            </p>
            <p>
              <strong>{t.evalPanel.credits}:</strong> {evaluation.outstandingL2Credits} / {evaluation.creditLimitForFullL3}{" "}
              {t.planner.cr}
            </p>
            <p>
              <strong>{t.evalPanel.form}:</strong>{" "}
              {evaluation.recommendedForm ? `${t.form[evaluation.recommendedForm]} (${evaluation.recommendedForm})` : t.evalPanel.noForm}
            </p>
            {evaluation.formSource && (
              <p>
                <strong>{t.evalPanel.formFile}:</strong> {evaluation.formSource.name}
              </p>
            )}
            {evaluation.reasons.length > 0 && (
              <div>
                <strong>{t.evalPanel.reasons}:</strong>
                <ul className="ml-5 list-disc">
                  {evaluation.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
            {evaluation.electiveChecks.length > 0 && (
              <div>
                <strong>{t.evalPanel.electiveChecks}:</strong>
                <ul className="ml-5 list-disc">
                  {evaluation.electiveChecks.map((c, i) => (
                    <li key={i}>
                      {c.isValid ? "✔" : "✘"} {c.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {evaluation.sources.length > 0 && (
              <div>
                <strong>{t.evalPanel.sources}:</strong>
                <ul className="ml-5 list-disc">
                  {evaluation.sources.map((s) => (
                    <li key={s.id}>
                      {s.name} [{s.id}]
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm italic">{t.evalPanel.noStatus}</p>
        )}
      </section>

      <section className="mb-5 break-inside-avoid">
        <h2 className="mb-1.5 text-base font-bold">{t.printSheet.steps}</h2>
        <ul className="space-y-1 text-sm">
          {[t.printSheet.step1, t.printSheet.step2, t.printSheet.step3, t.printSheet.step4].map((s) => (
            <li key={s}>☐ {s}</li>
          ))}
        </ul>
      </section>

      <p className="border-t border-slate-400 pt-2 text-xs">{t.printSheet.disclaimer}</p>
    </div>
  );
}
