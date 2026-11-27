import { z } from "zod";

export const CourseSchema = z.object({
  code: z.string().min(1),
  name: z.object({
    en: z.string(),
    fr: z.string(),
  }),
  level: z.enum(["L1", "L2", "L3"]),
  semester: z.number().int().min(1).max(6),
  credits: z.number().int().positive(),
  required: z.boolean().default(true),
  offered: z.boolean().default(true),
  teaching_language: z.enum(["en", "fr"]).optional(),
});

export const CourseFileSchema = z.object({
  academic_year: z.string().optional(),
  section: z.string().optional(),
  courses: z.array(CourseSchema),
});

export const ElectiveGroupSchema = z.object({
  semester: z.number().int().min(1).max(6),
  choose: z.number().int().positive(),
  offered_codes: z.array(z.string()),
  credit_options: z
    .array(
      z.object({
        course_count: z.number().int().positive(),
        credits_per_course: z.number().int().positive(),
      })
    )
    .optional(),
});

export const RulesSchema = z.object({
  elective_groups: z.array(ElectiveGroupSchema),
  l3_registration: z.object({
    form_if_no_outstanding_l2_courses: z.string(),
    form_if_any_outstanding_l2_course: z.string(),
    register_all_outstanding_l2_first: z.boolean(),
    annual_outstanding_l2_credit_limit_for_full_l3_plan: z.number().int(),
    above_limit: z.string(),
    cross_language_electives: z.string(),
  }),
  source_refs: z.object({
    elective_groups: z.array(z.string()),
    l3_registration: z.record(z.string(), z.string()),
  }),
  s6_registration: z.object({
    required_course_codes: z.array(z.string()),
    required_as_only_offered_choice: z.array(z.string()),
    elective_selection_column: z.string(),
    no_checkbox: z.string(),
    heavy_checkbox_teaching_language_by_form: z.object({
      fr: z.enum(["en", "fr"]),
      en: z.enum(["en", "fr"]),
    }),
    source_id: z.string(),
    recording: z.string(),
  }),
  registration_form_languages: z.object({
    fr: z.object({ L3: z.string(), L2_L3: z.string() }),
    en: z.object({ L3: z.string(), L2_L3: z.string() }),
  }),
});

export const SourceSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const SourcesFileSchema = z.object({
  sources: z.array(SourceSchema),
});

export type Course = z.infer<typeof CourseSchema>;
export type ElectiveGroup = z.infer<typeof ElectiveGroupSchema>;
export type RulesData = z.infer<typeof RulesSchema>;
export type SourceItem = z.infer<typeof SourceSchema>;