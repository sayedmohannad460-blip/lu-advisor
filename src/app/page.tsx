import AdvisorWorkspace from "@/components/AdvisorWorkspace";
import { loadAcademicData } from "@/data/loader";

export default function Home() {
  const { academicYear, section, courses, rules } = loadAcademicData();

  return (
    <AdvisorWorkspace
      academicYear={academicYear}
      section={section}
      l1Courses={courses.filter((c) => c.level === "L1")}
      l2Courses={courses.filter((c) => c.level === "L2")}
      l3Courses={courses.filter((c) => c.level === "L3")}
      electiveGroups={rules.elective_groups}
      creditLimitForFullL3={rules.l3_registration.annual_outstanding_l2_credit_limit_for_full_l3_plan}
    />
  );
}
