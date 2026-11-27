import coursesL1Raw from "./courses_l1.json";
import coursesL2Raw from "./courses_l2.json";
import coursesL3Raw from "./courses_l3.json";
import rulesRaw from "./rules.json";
import sourcesRaw from "./sources.json";

import {
  Course,
  CourseFileSchema,
  RulesData,
  RulesSchema,
  SourceItem,
  SourcesFileSchema,
} from "./schema";

export interface AcademicDataset {
  academicYear: string;
  section: string;
  courses: Course[];
  coursesByCode: Map<string, Course>;
  rules: RulesData;
  sourcesById: Map<string, SourceItem>;
}

let cachedDataset: AcademicDataset | null = null;

export function loadAcademicData(): AcademicDataset {
  if (cachedDataset) {
    return cachedDataset;
  }

  const l1 = CourseFileSchema.parse(coursesL1Raw);
  const l2 = CourseFileSchema.parse(coursesL2Raw);
  const l3 = CourseFileSchema.parse(coursesL3Raw);
  const rules = RulesSchema.parse(rulesRaw);
  const sourcesFile = SourcesFileSchema.parse(sourcesRaw);

  const allCourses: Course[] = [...l1.courses, ...l2.courses, ...l3.courses];

  const coursesByCode = new Map<string, Course>();
  for (const course of allCourses) {
    coursesByCode.set(course.code.toUpperCase(), course);
  }

  const sourcesById = new Map<string, SourceItem>();
  for (const src of sourcesFile.sources) {
    sourcesById.set(src.id, src);
  }

  cachedDataset = {
    academicYear: l3.academic_year ?? "2026-2027",
    section: l3.section ?? "III",
    courses: allCourses,
    coursesByCode,
    rules,
    sourcesById,
  };

  return cachedDataset;
}

export function getCourseByCode(code: string): Course | undefined {
  return loadAcademicData().coursesByCode.get(code.trim().toUpperCase());
}

export function getSourcesByIds(ids: string[]): SourceItem[] {
  const { sourcesById } = loadAcademicData();
  const uniqueIds = Array.from(new Set(ids));
  return uniqueIds
    .map((id) => sourcesById.get(id))
    .filter((item): item is SourceItem => Boolean(item));
}