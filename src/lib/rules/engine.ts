import {
  getCourseByCode,
  getSourcesByIds,
  loadAcademicData,
} from "@/data/loader";
import { Course, SourceItem } from "@/data/schema";

export type EvaluationStatus =
  | "ELIGIBLE_FULL_L3"
  | "ELIGIBLE_FULL_L3_WITH_L2"
  | "TRANSCRIPT_REVIEW_REQUIRED"
  | "UNDETERMINED";

export interface EvaluationInput {
  outstandingCourseCodes?: string[];
  selectedElectiveCodes?: string[];
  preferredLanguage?: "en" | "fr";
  hasCompleteInfo?: boolean;
}

export interface ElectiveCheckResult {
  semester: number;
  requiredCount: number;
  selectedCodes: string[];
  offeredCodes: string[];
  isValid: boolean;
  message: string;
}

export interface EvaluationResult {
  status: EvaluationStatus;
  recommendedForm: "L3" | "L2_L3" | null;
  formSource: SourceItem | null;
  outstandingL2Courses: Course[];
  outstandingL2Credits: number;
  creditLimitForFullL3: number;
  unknownCourseCodes: string[];
  notOfferedSelectedCourses: Course[];
  electiveChecks: ElectiveCheckResult[];
  reasons: string[];
  sources: SourceItem[];
}

export function evaluateRegistration(input: EvaluationInput): EvaluationResult {
  const dataset = loadAcademicData();
  const { rules } = dataset;
  const lang = input.preferredLanguage ?? "en";
  const limit =
    rules.l3_registration.annual_outstanding_l2_credit_limit_for_full_l3_plan;

  const reasons: string[] = [];
  const sourceIds: string[] = [];
  const unknownCourseCodes: string[] = [];
  const notOfferedSelectedCourses: Course[] = [];
  const electiveChecks: ElectiveCheckResult[] = [];

  // 1. إذا البيانات ناقصة ← حالة UNDETERMINED
  if (
    input.hasCompleteInfo === false ||
    input.outstandingCourseCodes === undefined
  ) {
    return {
      status: "UNDETERMINED",
      recommendedForm: null,
      formSource: null,
      outstandingL2Courses: [],
      outstandingL2Credits: 0,
      creditLimitForFullL3: limit,
      unknownCourseCodes: [],
      notOfferedSelectedCourses: [],
      electiveChecks: [],
      reasons: [
        "Missing student data: please specify your remaining/outstanding L2 courses (or confirm you have none) to determine your exact registration status.",
      ],
      sources: getSourcesByIds(["professor-registration-explanation"]),
    };
  }

  // 2. فحص وتصنيف المواد المتبقية
  const uniqueOutstanding = Array.from(
    new Set(
      input.outstandingCourseCodes
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  const outstandingL1Courses: Course[] = [];
  const outstandingL2Courses: Course[] = [];
  const outstandingL3Courses: Course[] = [];

  for (const code of uniqueOutstanding) {
    const course = getCourseByCode(code);
    if (!course) {
      unknownCourseCodes.push(code);
      continue;
    }
    if (course.level === "L1") {
      outstandingL1Courses.push(course);
    } else if (course.level === "L2") {
      outstandingL2Courses.push(course);
    } else if (course.level === "L3") {
      outstandingL3Courses.push(course);
    }
  }

  const outstandingL2Credits = outstandingL2Courses.reduce(
    (sum, course) => sum + course.credits,
    0
  );

  if (unknownCourseCodes.length > 0) {
    reasons.push(
      `Unrecognized course codes ignored: ${unknownCourseCodes.join(", ")}.`
    );
  }

  if (outstandingL3Courses.length > 0) {
    reasons.push(
      `L3 courses (${outstandingL3Courses.map((c) => c.code).join(", ")}) are not counted toward the outstanding L2 credit limit.`
    );
  }

  // 3. تحديد حالة التسجيل ونوع الاستمارة والمصادر
  const hasOutstandingL2 = outstandingL2Courses.length > 0;
  let status: EvaluationStatus;
  let recommendedForm: "L3" | "L2_L3" | null = null;
  let formSource: SourceItem | null = null;

  sourceIds.push("professor-registration-explanation");

  if (outstandingL1Courses.length > 0) {
    // في حال وجود مواد L1 متبقية لا نوصي باستمارة L3 تلقائياً
    status = "UNDETERMINED";
    reasons.push(
      `You listed outstanding L1 courses (${outstandingL1Courses.map((c) => c.code).join(", ")}). L3 registration rules require confirming your full transcript with the administration.`
    );
  } else {
    recommendedForm = hasOutstandingL2 ? "L2_L3" : "L3";
    const formSourceId = rules.registration_form_languages[lang][recommendedForm];
    sourceIds.push(formSourceId);
    formSource = getSourcesByIds([formSourceId])[0] ?? null;

    if (!hasOutstandingL2) {
      status = "ELIGIBLE_FULL_L3";
      reasons.push(
        "You have 0 outstanding L2 credits. Use the L3 registration form and register for the full L3 plan."
      );
    } else if (outstandingL2Credits <= limit) {
      status = "ELIGIBLE_FULL_L3_WITH_L2";
      reasons.push(
        `You have ${outstandingL2Credits} outstanding L2 credits (within the ${limit}-credit annual limit).`
      );
      reasons.push(
        "You must use the L2_L3 registration form, register all outstanding L2 courses first, and you are eligible for the full L3 plan."
      );
    } else {
      status = "TRANSCRIPT_REVIEW_REQUIRED";
      reasons.push(
        `You have ${outstandingL2Credits} outstanding L2 credits, which exceeds the ${limit}-credit annual limit for a full L3 plan.`
      );
      reasons.push(
        `You must use the L2_L3 registration form and register all outstanding L2 courses first. ${rules.l3_registration.above_limit}`
      );
    }
  }

  // 4. فحص المواد الاختيارية وربط قواعد S6 ومصادرها
  if (input.selectedElectiveCodes && input.selectedElectiveCodes.length > 0) {
    sourceIds.push(...rules.source_refs.elective_groups);

    const uniqueSelected = Array.from(
      new Set(
        input.selectedElectiveCodes
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean)
      )
    );

    const validSelectedCourses: Course[] = [];
    for (const code of uniqueSelected) {
      const course = getCourseByCode(code);
      if (!course) {
        if (!unknownCourseCodes.includes(code)) unknownCourseCodes.push(code);
        continue;
      }
      if (!course.offered) {
        notOfferedSelectedCourses.push(course);
        reasons.push(
          `Course ${course.code} (${course.name.en}) is NOT offered this academic year.`
        );
      } else {
        validSelectedCourses.push(course);
      }
    }

    const l3ElectiveGroups = rules.elective_groups.filter(
      (g) => g.semester === 5 || g.semester === 6
    );

    for (const group of l3ElectiveGroups) {
      const matched = validSelectedCourses
        .filter((c) => group.offered_codes.includes(c.code))
        .map((c) => c.code);

      const isValid = matched.length === group.choose;
      electiveChecks.push({
        semester: group.semester,
        requiredCount: group.choose,
        selectedCodes: matched,
        offeredCodes: group.offered_codes,
        isValid,
        message: isValid
          ? `Semester ${group.semester}: valid selection (${matched.join(", ")}).`
          : `Semester ${group.semester}: choose exactly ${group.choose} from [${group.offered_codes.join(", ")}] (currently selected: ${matched.length}).`,
      });
    }

    // تنبيهات ومصدر الفصل السادس (S6) إذا اختار الطالب مواد من S6
    const hasS6Selection = validSelectedCourses.some((c) => c.semester === 6);
    if (hasS6Selection) {
      sourceIds.push(rules.s6_registration.source_id);
      if (rules.s6_registration.required_as_only_offered_choice.length > 0) {
        reasons.push(
          `Semester 6 note: ${rules.s6_registration.required_as_only_offered_choice.join(", ")} is effectively required as the only offered choice in its group.`
        );
      }
      const heavyLang =
        rules.s6_registration.heavy_checkbox_teaching_language_by_form[lang];
      reasons.push(
        `Semester 6 form note (${lang.toUpperCase()} form): heavy-checkbox elective courses are taught in ${heavyLang.toUpperCase()}.`
      );
    }

    reasons.push(rules.l3_registration.cross_language_electives);
  }

  return {
    status,
    recommendedForm,
    formSource,
    outstandingL2Courses,
    outstandingL2Credits,
    creditLimitForFullL3: limit,
    unknownCourseCodes,
    notOfferedSelectedCourses,
    electiveChecks,
    reasons,
    sources: getSourcesByIds(sourceIds),
  };
}