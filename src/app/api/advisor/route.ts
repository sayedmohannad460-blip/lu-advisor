import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { loadAcademicData, type AcademicDataset } from "@/data/loader";
import type { Course } from "@/data/schema";
import { evaluateRegistration, type EvaluationResult } from "@/lib/rules/engine";
import { checkRateLimit } from "@/lib/rateLimit";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const FALLBACK_GROQ_MODEL = "qwen/qwen3.8-27b";
const GROQ_TIMEOUT_MS = 25_000;

interface OptionalFaqItem {
  id?: number | string;
  category?: string;
  question?: string;
  answer?: string;
  tags?: string[];
  source?: string;
  status?: string;
  updated_at?: string;
}

let cachedOptionalFaq: OptionalFaqItem[] | null = null;

/** Safely loads optional FAQ/knowledge JSON files from src/data/ if present (non-throwing). */
function loadOptionalFaqKnowledge(): OptionalFaqItem[] {
  if (cachedOptionalFaq !== null) return cachedOptionalFaq;
  const items: OptionalFaqItem[] = [];
  const dataDir = path.join(process.cwd(), "src", "data");
  for (const file of ["faq.json", "knowledge.json"]) {
    try {
      const fullPath = path.join(dataDir, file);
      if (!fs.existsSync(fullPath)) continue;
      const raw = JSON.parse(fs.readFileSync(fullPath, "utf8")) as unknown;
      const arr = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object"
          ? ((raw as Record<string, unknown>).items ??
              (raw as Record<string, unknown>).faq ??
              (raw as Record<string, unknown>).entries)
          : null;
      if (Array.isArray(arr)) {
        for (const entry of arr) {
          if (entry && typeof entry === "object") {
            const obj = entry as OptionalFaqItem;
            if (typeof obj.question === "string" && typeof obj.answer === "string") {
              items.push(obj);
            }
          }
        }
      }
    } catch {
      // Ignore malformed optional files; never crash the advisor route
    }
  }
  cachedOptionalFaq = items;
  return items;
}

/** Multilingual topic bridges so EN/FR/Arabizi queries match Arabic FAQ entries accurately. */
const FAQ_TOPIC_BRIDGES: Array<{ queryRe: RegExp; arabicBoostTerms: string[] }> = [
  {
    queryRe: /\b(?:tuition|fee|fees|cost|price|payment|libanpost|frais|scolarite|rsoum|rousoum)\b|رسوم|قسط|أقساط|دفع/i,
    arabicBoostTerms: ["رسوم", "التسجيل", "السنوية", "libanpost", "ضمان"],
  },
  {
    queryRe: /\b(?:insurance|health|nssf|cnss|assurance|sante|daman)\b|ضمان|صحي/i,
    arabicBoostTerms: ["ضمان", "الصحي", "libanpost"],
  },
  {
    queryRe: /\b(?:sisol|siscode|password|student\s*card|carte\s*etudiant)\b|بطاقة\s*الطالب|كلمة\s*السر/i,
    arabicBoostTerms: ["sisol", "siscode", "بطاقة", "كلمة", "السر"],
  },
  {
    queryRe: /\b(?:documents?|papers?|papiers?|pieces?|first\s*time|nouveau|new\s*student)\b|مستندات|أوراق|اوراق|أول\s*مرة/i,
    arabicBoostTerms: ["المستندات", "المطلوبة", "لأول", "مرة", "sisol"],
  },
  {
    queryRe: /\b(?:when|dates?|deadline|registration\s*dates?|quand|debut|inscription\s*administrative)\b|متى|موعد|مواعيد|تاريخ|التسجيل\s*الإداري/i,
    arabicBoostTerms: ["متى", "يبدأ", "التسجيل", "الإداري", "الأكاديمي", "sisol"],
  },
  {
    queryRe: /\b(?:exam|exams|examens?|partiel|final|second\s*session|rattrapage|session\s*2)\b|امتحان|امتحانات|جزئي|نهائي|دورة\s*ثانية/i,
    arabicBoostTerms: ["امتحانات", "الامتحان", "الدورة", "الثانية", "العلامة", "الجزئي", "النهائي"],
  },
  {
    queryRe: /\b(?:compensation|passing\s*grade|pass\s*mark|note\s*de\s*passage|gpa|moyenne|average)\b|تعويض|علامة\s*النجاح|معدل/i,
    arabicBoostTerms: ["تعويض", "علامة", "النجاح", "معدل", "50", "40", "55"],
  },
  {
    queryRe: /\b(?:lmd|credits?\s*per|180|36\s*credits?|max(?:imum)?\s*credits?|hours?\s*per\s*credit|td|tp|duration|max(?:imum)?\s*years?)\b|نظام\s*ال|180|36|ساعة\s*تدريس|الحد\s*الأقصى/i,
    arabicBoostTerms: ["lmd", "رصيد", "180", "36", "ساعة", "سنوات", "الإجازة"],
  },
  {
    queryRe: /\b(?:master|masters|m1|m2|postgraduate|interview|entretien|phd|doctorate)\b|ماستر|ماجستير|مقابلة|دكتوراه/i,
    arabicBoostTerms: ["ماستر", "m1", "m2", "قبول", "مقابلات", "الدراسات", "العليا"],
  },
  {
    queryRe: /\b(?:equivalenc(?:y|ies)|transfer|change\s*major|branch\s*transfer|changement|transfert)\b|معادلة|معادلات|إعفاء|انتقال\s*من\s*فرع|تغيير\s*اختصاص/i,
    arabicBoostTerms: ["معادلات", "إعفاءات", "انتقال", "فرع", "تغيير", "اختصاص"],
  },
  {
    queryRe: /\b(?:certificate|attestation|transcript|releve|enrollment\s*proof|shihade|ifade)\b|إفادة|افادة|كشف\s*علامات/i,
    arabicBoostTerms: ["إفادة", "تسجيل", "كشف", "علامات", "إنهاء", "شؤون", "الطلاب"],
  },
  {
    queryRe: /\b(?:internship|stage|senior\s*project|graduation\s*project|projet\s*de\s*fin)\b|تدريب|مشروع\s*التخرج/i,
    arabicBoostTerms: ["تدريب", "stage", "مشروع", "التخرج"],
  },
];

function normalizeArabicToken(tok: string): string {
  let t = tok
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
  if (t.length > 3 && t.startsWith("ال")) {
    t = t.slice(2);
  }
  return t;
}

const FAQ_STOPWORDS = new Set(
  [
    // Arabic generic & question stopwords
    "ما", "هي", "هو", "هل", "فيني", "فينا", "ممكن", "شو", "وشو", "كيف", "متي", "كم", "اين",
    "في", "من", "علي", "عن", "الي", "مع", "او", "و", "ان", "التي", "الذي", "هذا", "هذه",
    "ماذا", "اذا", "كل", "بين", "يوجد", "توجد", "لدي", "عندي", "بقدر", "اقدر", "بدي",
    "سنه", "دراسي", "دراسيه", "جامعي", "جامعيه", "شرط", "شروط", "طالب", "طلاب", "جامعه",
    "لبنانيه", "كليه", "علوم", "فرع", "ثالث", "ماده", "مواد", "فصل", "فصول", "نظام",
    // English stopwords
    "the", "what", "how", "when", "where", "why", "who", "can", "could", "should", "would",
    "is", "are", "was", "were", "do", "does", "did", "in", "of", "for", "to", "from", "with",
    "about", "and", "or", "a", "an", "my", "i", "me", "year", "academic", "university",
    "student", "faculty", "rules", "conditions", "policy",
    // French stopwords
    "le", "la", "les", "de", "du", "des", "un", "une", "est", "sont", "pour", "avec", "dans",
    "sur", "et", "ou", "que", "qui", "quoi", "quel", "quelle", "quels", "quelles", "comment",
    "quand", "puis", "peut", "je", "mon", "ma", "mes", "annee", "universitaire", "etudiant",
    "faculte", "conditions", "regles",
  ].map(normalizeArabicToken)
);

function tokenizeForFaq(text: string): string[] {
  return normalizeText(text)
    .split(" ")
    .map(normalizeArabicToken)
    .filter((tok) => tok.length >= 2 && !FAQ_STOPWORDS.has(tok));
}

/** Finds high-relevance verified FAQ items for a student message (returns [] when no strong topic match). */
function findRelevantFaqItems(
  message: string,
  faqItems: OptionalFaqItem[],
  maxItems = 4
): OptionalFaqItem[] {
  if (faqItems.length === 0) return [];
  const normMsg = normalizeText(message);
  const directTokens = Array.from(new Set(tokenizeForFaq(message)));

  const bridgedTokens = new Set<string>();
  for (const bridge of FAQ_TOPIC_BRIDGES) {
    if (bridge.queryRe.test(normMsg) || bridge.queryRe.test(message)) {
      for (const term of bridge.arabicBoostTerms) {
        for (const t of tokenizeForFaq(term)) bridgedTokens.add(t);
      }
    }
  }

  if (directTokens.length === 0 && bridgedTokens.size === 0) return [];

  const scored: Array<{ item: OptionalFaqItem; score: number }> = [];
  for (const item of faqItems) {
    const qTokens = new Set(tokenizeForFaq(item.question ?? ""));
    const aTokens = new Set(tokenizeForFaq(`${item.category ?? ""} ${item.answer ?? ""}`));

    let directMatches = 0;
    let directQuestionMatches = 0;
    let bridgeMatches = 0;
    let bridgeQuestionMatches = 0;
    let score = 0;

    for (const tok of directTokens) {
      if (qTokens.has(tok)) {
        directMatches += 1;
        directQuestionMatches += 1;
        score += 3;
      } else if (aTokens.has(tok)) {
        directMatches += 1;
        score += 1.5;
      }
    }

    for (const tok of bridgedTokens) {
      if (directTokens.includes(tok)) continue;
      if (qTokens.has(tok)) {
        bridgeMatches += 1;
        bridgeQuestionMatches += 1;
        score += 2.5;
      } else if (aTokens.has(tok)) {
        bridgeMatches += 1;
        score += 1;
      }
    }

    const directRatio = directTokens.length > 0 ? directMatches / directTokens.length : 0;
    const hasCoreTopicMatch = directQuestionMatches >= 1 || bridgeQuestionMatches >= 2;
    const passesThreshold =
      hasCoreTopicMatch &&
      (directMatches >= 2 || (directTokens.length > 0 && directRatio >= 0.45) || bridgeMatches >= 2);

    if (passesThreshold && score >= 4) {
      scored.push({ item, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((s) => s.item);
}

const AdvisorRequestSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  outstandingCourseCodes: z
    .array(z.string().trim().min(1).max(20))
    .max(30)
    .optional(),
  selectedElectiveCodes: z
    .array(z.string().trim().min(1).max(20))
    .max(20)
    .optional(),
  hasConfirmedL2Status: z.boolean().default(false),
  preferredLanguage: z.enum(["en", "fr"]).default("en"),
});

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

interface ExtractedEntities {
  outstandingCourseCodes: string[];
  selectedElectiveCodes: string[];
  confirmedNoOutstandingL2: boolean;
  explicitFormLanguage: "en" | "fr" | "none";
}

class GroqError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "GroqError";
  }
}

const GroqResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }),
      })
    )
    .min(1),
});

function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Verified informal EN/FR/AR/Arabizi course aliases mapped strictly to official catalog codes. */
const COURSE_ALIASES: Array<{ code: string; pattern: RegExp }> = [
  { code: "I2204", pattern: /\b(?:imperative\s+prog(?:ramming)?)\b|برمجة\s+إجرائية/i },
  { code: "I2206", pattern: /\b(?:data\s+structures?|structures?\s+de\s+donnees)\b|هياكل\s+البيانات/i },
  { code: "I2208", pattern: /\b(?:computer\s+networks?|reseaux)\b|شبكات\s+الحاسوب/i },
  { code: "I2210", pattern: /\b(?:database\s*1|databases?\s*i|db\s*1|bd\s*1)\b|قواعد\s+بيانات\s*1/i },
  { code: "I2211", pattern: /\b(?:oop|object\s+oriented|poo|orientee?\s+objet)\b|برمجة\s+كائنية/i },
  { code: "I2203", pattern: /\b(?:operating\s+systems?\s*1|os\s*1|systemes?\s+1)\b|نظم\s+تشغيل\s*1/i },
  { code: "I3303", pattern: /\b(?:operating\s+systems?\s*2|os\s*2)\b|نظم\s+تشغيل\s*2/i },
  { code: "I3306", pattern: /\b(?:database\s*2|databases?\s*ii|db\s*2|bd\s*2)\b|قواعد\s+بيانات\s*2/i },
  { code: "I3335", pattern: /\b(?:artificial\s+intelligence|intro(?:duction)?\s+to\s+ai)\b|ذكاء\s+اصطناعي/i },
  { code: "I3336", pattern: /\b(?:cybersecurity|cyber\s+security)\b|أمن\s+سيبراني/i },
  { code: "I3350", pattern: /\b(?:mobile\s+app(?:lication)?s?\s+dev(?:elopment)?|mobile\s+dev)\b|تطوير\s+تطبيقات\s+موبايل/i },
  { code: "I3351", pattern: /\b(?:systems?\s+admin(?:istration)?)\b|إدارة\s+الأنظمة/i },
  { code: "I3340", pattern: /\b(?:parallel\s+prog(?:ramming)?)\b|برمجة\s+متوازية/i },
];

/** Deterministic local extraction from student message + official course catalog (0 LLM tokens). */
function extractLocally(message: string, dataset: AcademicDataset): ExtractedEntities {
  const matchedCourses = new Map<string, Course>();

  // 1. Direct course code matches (e.g. I2204, M1100, DRH300, L3300)
  const codeRegex = /\b[A-Za-z]{1,4}\d{3,4}\b/g;
  for (const match of message.matchAll(codeRegex)) {
    const code = match[0].toUpperCase();
    const course = dataset.coursesByCode.get(code);
    if (course) {
      matchedCourses.set(course.code, course);
    }
  }

  // 2. Bilingual course name matches (EN / FR) & verified informal aliases
  const normMsg = normalizeText(message);
  if (normMsg.length >= 4) {
    for (const course of dataset.courses) {
      if (matchedCourses.has(course.code)) continue;
      for (const rawName of [course.name.en, course.name.fr]) {
        const normName = normalizeText(rawName);
        if (normName.length < 6) continue;
        const phraseRe = new RegExp(`(?:^|\\s)${escapeRegExp(normName)}(?:\\s|$)`);
        if (phraseRe.test(normMsg)) {
          matchedCourses.set(course.code, course);
          break;
        }
      }
    }
    for (const alias of COURSE_ALIASES) {
      if (matchedCourses.has(alias.code)) continue;
      if (alias.pattern.test(normMsg) || alias.pattern.test(message)) {
        const course = dataset.coursesByCode.get(alias.code);
        if (course) matchedCourses.set(course.code, course);
      }
    }
  }

  const outstandingCourseCodes: string[] = [];
  const selectedElectiveCodes: string[] = [];

  for (const course of matchedCourses.values()) {
    if (course.level === "L1" || course.level === "L2") {
      outstandingCourseCodes.push(course.code);
    } else if (course.level === "L3" && !course.required) {
      selectedElectiveCodes.push(course.code);
    }
  }

  // 3. Explicit "no remaining / passed all L2" confirmation (EN / FR / AR / Arabizi)
  const noL2Patterns: RegExp[] = [
    /\b(?:no|zero|0)\s+(?:remaining|outstanding|failed|left)?\s*l2\b/i,
    /\b(?:passed|finished|completed|cleared)\s+(?:all|every)\s+l2\b/i,
    /\bno\s+l2\s+(?:courses?|credits?)\s+(?:left|remaining|outstanding)\b/i,
    /\b(?:aucun|pas\s+de|0|zero)\s+(?:cours|credits?)?\s*(?:de\s+)?l2\b/i,
    /\b(?:valide|reussi|termine)\s+(?:toute\s+la\s+l2|tous\s+les\s+cours\s+(?:de\s+)?l2)\b/i,
    /(?:نجحت\s+ب(?:كل|جميع)\s+مواد|خلصت\s+كل\s+مواد|ما\s+(?:عندي|عليّ|علي|بقي\s+علي)\s*(?:أي\s*)?مواد\s*(?:متبقية|رسوب)?\s*(?:l2|السنة\s*الثانية)?|لا\s+(?:توجد|يوجد)\s*(?:عليّ|لدي)?\s*مواد\s*l2|صفر\s*(?:مواد|أرصدة)\s*l2)/i,
    /\b(?:najahet|naja7et|khalaset|5alaset)\s+(?:b\s*)?(?:kel|koul|kill)\s+(?:mawed\s*)?l2\b/i,
    /\bma\s+(?:3ande|ande|3indi|3layye|alayye)\s+(?:ay\s+)?(?:mawed\s*)?l2\b/i,
  ];
  const confirmedNoOutstandingL2 =
    outstandingCourseCodes.length === 0 &&
    noL2Patterns.some((re) => re.test(normMsg) || re.test(message));

  // 4. Explicit form/section language request
  const asksFrench =
    /\b(?:french|francais|section\s+fr|fiche\s+fr|fransi)\b/i.test(normMsg) ||
    /(?:الفرنسية|فرنسي|استمارة\s+فرنسي)/.test(message);
  const asksEnglish =
    /\b(?:english|anglais|section\s+en|fiche\s+en|englizi)\b/i.test(normMsg) ||
    /(?:الإنجليزية|الانجليزية|إنجليزي|انجليزي|استمارة\s+(?:إنجليزي|انجليزي))/.test(message);

  let explicitFormLanguage: "en" | "fr" | "none" = "none";
  if (asksFrench && !asksEnglish) explicitFormLanguage = "fr";
  else if (asksEnglish && !asksFrench) explicitFormLanguage = "en";

  return {
    outstandingCourseCodes,
    selectedElectiveCodes,
    confirmedNoOutstandingL2,
    explicitFormLanguage,
  };
}

function detectReplyLanguage(message: string, fallback: "en" | "fr"): "ar" | "en" | "fr" {
  if (/[\u0600-\u06FF]/.test(message)) return "ar";
  const norm = normalizeText(message);
  // Arabizi detection -> reply clearly in Arabic
  if (/\b(?:shu|shou|kif|keef|bade|baddi|fiye|fiyye|mawed|mawadd|rasib|raseb|najahet|naja7et|fasel|3ande|3layye|ayya|emtan|rsoum|rousoum)\b/.test(norm)) {
    return "ar";
  }
  if (
    /\b(?:bonjour|salut|merci|quelle|quels|quelles|cours|optionnels?|fiche|inscription|semestre|credits?|restants?|puis|je|suis|est|pour|avec|sans|frais|examens?|passage|moyenne)\b/.test(
      norm
    )
  ) {
    return "fr";
  }
  if (/\b(?:which|what|how|can|should|form|electives?|courses?|credits?|semester|owe|failed|fees|exams?|pass|transition)\b/.test(norm)) {
    return "en";
  }
  return fallback;
}

interface CourseListIntent {
  isCourseListQuery: boolean;
  level?: "L1" | "L2" | "L3";
  semester?: 1 | 2 | 3 | 4 | 5 | 6;
  offeredOnly: boolean;
  electivesOnly: boolean;
}

/** Multilingual course-query parser supporting AR / EN / FR / Arabizi, levels L1-L3, and absolute or year-relative semesters S1-S6. */
function parseCourseListIntent(message: string): CourseListIntent {
  const norm = normalizeText(message);

  // 1. Academic level (L1 / L2 / L3)
  let level: "L1" | "L2" | "L3" | undefined;
  if (
    /\b(?:l3|year\s*3|third\s+year|3eme\s+annee|troisieme\s+annee)\b/i.test(norm) ||
    /(?:سنة\s*(?:ثالثة|تالتة)|السنة\s*(?:الثالثة|التالتة)|(?:^|\s)(?:ثالثة|تالتة)(?:\s|$))/.test(message)
  ) {
    level = "L3";
  } else if (
    /\b(?:l2|year\s*2|second\s+year|2eme\s+annee|deuxieme\s+annee)\b/i.test(norm) ||
    /(?:سنة\s*(?:ثانية|تانية)|السنة\s*(?:الثانية|التانية)|(?:^|\s)(?:ثانية|تانية)(?:\s|$))/.test(message)
  ) {
    level = "L2";
  } else if (
    /\b(?:l1|year\s*1|first\s+year|1ere\s+annee|premiere\s+annee)\b/i.test(norm) ||
    /(?:سنة\s*(?:أولى|اولى)|السنة\s*(?:الأولى|الاولى)|(?:^|\s)(?:أولى|اولى)(?:\s|$))/.test(message)
  ) {
    level = "L1";
  }

  // 2. Semester (absolute S1..S6 OR relative 1st/2nd semester mapped via level)
  let semester: 1 | 2 | 3 | 4 | 5 | 6 | undefined;

  const explicitS = norm.match(/\bs([1-6])\b/i);
  if (explicitS) {
    semester = Number(explicitS[1]) as 1 | 2 | 3 | 4 | 5 | 6;
  } else if (
    /\b(?:semester\s*6|semestre\s*6|sixth\s+semester|6th\s+semester|6eme\s+semestre|sixieme\s+semestre)\b/i.test(norm) ||
    /(?:ال)?فصل\s*(?:ال)?(?:سادس|6)/.test(message)
  ) {
    semester = 6;
  } else if (
    /\b(?:semester\s*5|semestre\s*5|fifth\s+semester|5th\s+semester|5eme\s+semestre|cinquieme\s+semestre)\b/i.test(norm) ||
    /(?:ال)?فصل\s*(?:ال)?(?:خامس|5)/.test(message)
  ) {
    semester = 5;
  } else if (
    /\b(?:semester\s*4|semestre\s*4|fourth\s+semester|4th\s+semester|4eme\s+semestre|quatrieme\s+semestre)\b/i.test(norm) ||
    /(?:ال)?فصل\s*(?:ال)?(?:رابع|4)/.test(message)
  ) {
    semester = 4;
  } else if (
    /\b(?:semester\s*3|semestre\s*3|third\s+semester|3rd\s+semester|3eme\s+semestre|troisieme\s+semestre)\b/i.test(norm) ||
    /(?:ال)?فصل\s*(?:ال)?(?:ثالث|تالت|3)/.test(message)
  ) {
    semester = 3;
  } else {
    const isRelFirst =
      /\b(?:semester\s*1|semestre\s*1|first\s+semester|1st\s+semester|1er\s+semestre|premier\s+semestre|fasel\s*(?:awal|1))\b/i.test(
        norm
      ) || /(?:ال)?فصل\s*(?:ال)?(?:أول|اول|1)/.test(message);
    const isRelSecond =
      /\b(?:semester\s*2|semestre\s*2|second\s+semester|2nd\s+semester|2eme\s+semestre|deuxieme\s+semestre|fasel\s*(?:tani|thani|2))\b/i.test(
        norm
      ) || /(?:ال)?فصل\s*(?:ال)?(?:ثاني|تاني|2)/.test(message);

    if (isRelFirst) {
      semester = level === "L3" ? 5 : level === "L2" ? 3 : 1;
    } else if (isRelSecond) {
      semester = level === "L3" ? 6 : level === "L2" ? 4 : 2;
    }
  }

  // 3. Optional filters
  const electivesOnly =
    /\b(?:electives?|optional|optionnels?|options?)\b/i.test(norm) ||
    /(?:اختياري|اختيارية|الاختيارية)/.test(message);
  const offeredOnly =
    /\b(?:offered|available|offerts?|disponibles?)\b/i.test(norm) ||
    /(?:مطروح|مطروحة|متاح|متاحة)/.test(message);

  // 4. Determine whether the user is asking to list/show courses (and not asking about eligibility/forms)
  const asksAboutEligibilityOrForm =
    /\b(?:owe|failed|remaining|outstanding|eligible|eligibility|form|fiche|inscription|register|registration|plan|full\s+l3|limit|credits?\s+left)\b/i.test(
      norm
    ) ||
    /(?:بقي\s+علي|متبقية|رسوب|راسب|استمارة|مؤهل|تسجيل\s+كامل|الحد\s+السنوي|أرصدة\s+متبقية)/.test(message);

  const hasCourseListCue =
    /\b(?:courses?|subjects?|modules?|curriculum|syllabus|program|programme|cours|matieres?|electives?|optionnels?|options?|mawed|mawadd)\b/i.test(
      norm
    ) || /(?:مواد|المواد|مقررات|منهج|اختياري|اختيارية)/.test(message);

  const isCourseListQuery =
    !asksAboutEligibilityOrForm &&
    hasCourseListCue &&
    Boolean(level || semester || electivesOnly);

  return {
    isCourseListQuery,
    level,
    semester,
    offeredOnly,
    electivesOnly,
  };
}

/** Detects topics strictly NOT documented in either faq.json or the official dataset. */
function isUndocumentedTopic(message: string): boolean {
  const norm = normalizeText(message);
  const asksSecondSessionMidterm =
    (/\b(?:second\s+session|session\s*2|rattrapage)\b/i.test(norm) || /(?:دورة\s*ثانية|الدورة\s*الثانية)/.test(message)) &&
    (/\b(?:partiel|midterm|continuous|carry\s*over|keep)\b/i.test(norm) || /(?:جزئي|الجزئي|علامة\s*الجزئي|تُحتسب|يُحتسب|تبقى)/.test(message));
  const asksProjectTeamOrSupervisor =
    (/\b(?:project|senior\s+project|projet)\b/i.test(norm) || /(?:مشروع\s*التخرج|المشروع)/.test(message)) &&
    (/\b(?:team|group|partner|members?|supervisor|advisor|encadrant|jury)\b/i.test(norm) ||
      /(?:فريق|مجموعة|ثنائي|شريك|أعضاء|مشرف|دكتور\s*مشرف|لجنة)/.test(message));

  return (
    // Academic freeze / deferral (Gel)
    /\b(?:gel|freeze|freezing|defer|deferral|report\s+d\s*annee|suspension\s+d\s*etudes)\b/i.test(norm) ||
    /(?:تجميد|جمّد|جمد|أجمّد|اجمد|تأجيل\s*(?:السنة|الدراسة|العام)|تاجيل\s*(?:السنة|الدراسة|العام))/.test(message) ||
    // Unverified L1->L2 promotion / 42-credit thresholds
    /\b(?:l1\s*(?:to|->|vers)\s*l2|pass(?:ing)?\s+from\s+l1|passage\s+(?:en\s+)?l2|promotion\s+(?:to\s+)?l2|42\s*credits?)\b/i.test(
      norm
    ) ||
    /(?:انتقال\s+من\s+(?:السنة\s*)?(?:الأولى|الاولى|l1)|ترفيع\s+(?:من\s+)?(?:الأولى|الاولى|l1)|42\s*رصيد)/.test(message) ||
    // Undocumented prerequisites, scholarships, attendance percentage, grade appeal deadlines
    /\b(?:prerequisite|prerequisites|prerequis|scholarship|scholarships|bourse|attendance\s*(?:rate|policy|percentage|limit)|absence\s*(?:rate|policy|limit)|grade\s*appeal|recorrection|recheck\s*deadline)\b/i.test(
      norm
    ) ||
    /(?:متطلب\s*سابق|متطلبات\s*سابقة|منح\s*دراسية|منحة\s*دراسية|نسبة\s*(?:الحضور|الغياب)|حد\s*الغياب|حرمان|اعتراض\s*على\s*(?:العلامة|علامة)|تظلم|مهلة\s*(?:الاعتراض|المراجعة)|مراجعة\s*(?:العلامة|علامة))/.test(
      message
    ) ||
    asksSecondSessionMidterm ||
    asksProjectTeamOrSupervisor
  );
}

function asksAboutElectives(message: string): boolean {
  const norm = normalizeText(message);
  return (
    /\b(?:elective|electives|optional|optionnel|optionnels|options?|s5|s6|semester\s*[56]|semestre\s*[56]|choose|choisir)\b/i.test(
      norm
    ) || /(?:اختياري|اختيارية|الفصل\s*(?:الخامس|السادس|5|6))/.test(message)
  );
}

function asksAboutL1(message: string): boolean {
  const norm = normalizeText(message);
  return (
    /\b(?:l1|s1|s2|semester\s*[12]|semestre\s*[12]|first\s+year|premiere\s+annee)\b/i.test(norm) ||
    /(?:السنة\s*الأولى|السنة\s*الاولى|الفصل\s*(?:الأول|الاول|الثاني|1|2))/.test(message)
  );
}

/** Computes exact course counts directly from dataset.courses for grounded answers. */
function buildCourseCounts(dataset: AcademicDataset) {
  const courses = dataset.courses;
  const byLevel = { L1: 0, L2: 0, L3: 0 };
  const byLevelOffered = { L1: 0, L2: 0, L3: 0 };
  const bySemester: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0 };
  const bySemesterOffered: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0 };
  let totalOffered = 0;
  let electivesTotal = 0;
  let electivesOffered = 0;
  const electivesByLevel = { L1: 0, L2: 0, L3: 0 };
  const electivesOfferedBySemester: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0 };

  for (const c of courses) {
    byLevel[c.level] += 1;
    const semKey = String(c.semester);
    bySemester[semKey] = (bySemester[semKey] ?? 0) + 1;
    if (c.offered) {
      totalOffered += 1;
      byLevelOffered[c.level] += 1;
      bySemesterOffered[semKey] = (bySemesterOffered[semKey] ?? 0) + 1;
    }
    if (!c.required) {
      electivesTotal += 1;
      electivesByLevel[c.level] += 1;
      if (c.offered) {
        electivesOffered += 1;
        electivesOfferedBySemester[semKey] = (electivesOfferedBySemester[semKey] ?? 0) + 1;
      }
    }
  }

  return {
    total_courses: courses.length,
    total_offered_courses: totalOffered,
    by_level: byLevel,
    by_level_offered: byLevelOffered,
    by_semester: bySemester,
    by_semester_offered: bySemesterOffered,
    electives_total: electivesTotal,
    electives_offered: electivesOffered,
    electives_by_level: electivesByLevel,
    electives_offered_by_semester: electivesOfferedBySemester,
  };
}

/** Builds a compact, token-efficient subset of courses relevant to the student's question. */
function buildRelevantCourses(
  message: string,
  dataset: AcademicDataset,
  mergedOutstanding: string[] | undefined,
  mergedElectives: string[]
) {
  const selected = new Map<string, Course>();
  const add = (c: Course | undefined) => {
    if (c) selected.set(c.code, c);
  };

  for (const code of mergedOutstanding ?? []) add(dataset.coursesByCode.get(code.toUpperCase()));
  for (const code of mergedElectives) add(dataset.coursesByCode.get(code.toUpperCase()));

  const intent = parseCourseListIntent(message);
  if (intent.semester || intent.level || intent.electivesOnly) {
    for (const c of dataset.courses) {
      if (intent.semester && c.semester !== intent.semester) continue;
      if (!intent.semester && intent.level && c.level !== intent.level) continue;
      if (intent.electivesOnly && c.required) continue;
      if (intent.offeredOnly && !c.offered) continue;
      add(c);
    }
  } else {
    if (asksAboutElectives(message)) {
      for (const c of dataset.courses) {
        if (c.level === "L3" && !c.required) add(c);
      }
    }
    if (asksAboutL1(message)) {
      for (const c of dataset.courses) {
        if (c.level === "L1") add(c);
      }
    }
  }

  return Array.from(selected.values()).map((c) => ({
    code: c.code,
    en: c.name.en,
    fr: c.name.fr,
    level: c.level,
    sem: c.semester,
    cr: c.credits,
    req: c.required,
    offered: c.offered,
    ...(c.teaching_language ? { lang: c.teaching_language } : {}),
  }));
}

function shortenSourceName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("fiche") && lower.includes("l2_l3")) {
    if (lower.includes("eng")) return "Fiche L2/L3 (EN)";
    if (lower.includes("fr")) return "Fiche L2/L3 (FR)";
  }
  if (lower.includes("fiche") && lower.includes("l3")) {
    if (lower.includes("eng")) return "Fiche L3 (EN)";
    if (lower.includes("fr")) return "Fiche L3 (FR)";
  }
  if (lower.includes("wa0051") || lower.includes("transcript")) {
    return "Transcripts WA0051–54";
  }
  return name;
}

/** Returns exact digits only when the student asks specifically for a course count. */
function tryAnswerCourseCount(message: string, dataset: AcademicDataset): string | null {
  const norm = normalizeText(message);
  const asksCount =
    /\b(?:how\s+many\s+(?:courses?|electives?|subjects?)|number\s+of\s+(?:courses?|electives?|subjects?)|combien\s+de\s+(?:cours|matieres?|options?)|nombre\s+de\s+(?:cours|matieres?|options?))\b/i.test(
      norm
    ) || /(?:كم\s+(?:مادة|مواد|مادة\s+اختيارية)|عدد\s+(?:المواد|مواد))/.test(message);

  if (!asksCount) return null;

  const counts = buildCourseCounts(dataset);
  const wantsElectives =
    /\b(?:electives?|optionnels?|options?)\b/i.test(norm) || /(?:اختياري|اختيارية)/.test(message);
  const wantsOffered =
    /\b(?:offered|available|offerts?|disponibles?)\b/i.test(norm) || /(?:مطروح|مطروحة|متاح|متاحة)/.test(message);

  // Semester match (1..6)
  let sem: string | null = null;
  const semMatch = norm.match(/\b(?:s|semester\s*|semestre\s*)([1-6])\b/i);
  if (semMatch) sem = semMatch[1];
  else if (/الفصل\s*(?:الأول|الاول|1)/.test(message)) sem = "1";
  else if (/الفصل\s*(?:الثاني|2)/.test(message)) sem = "2";
  else if (/الفصل\s*(?:الثالث|3)/.test(message)) sem = "3";
  else if (/الفصل\s*(?:الرابع|4)/.test(message)) sem = "4";
  else if (/الفصل\s*(?:الخامس|5)/.test(message)) sem = "5";
  else if (/الفصل\s*(?:السادس|6)/.test(message)) sem = "6";

  if (sem) {
    if (wantsElectives) return String(counts.electives_offered_by_semester[sem] ?? 0);
    return String((wantsOffered ? counts.by_semester_offered[sem] : counts.by_semester[sem]) ?? 0);
  }

  // Level match (L1/L2/L3)
  let level: "L1" | "L2" | "L3" | null = null;
  if (/\bl1\b/i.test(norm) || /السنة\s*(?:الأولى|الاولى)/.test(message)) level = "L1";
  else if (/\bl2\b/i.test(norm) || /السنة\s*الثانية/.test(message)) level = "L2";
  else if (/\bl3\b/i.test(norm) || /السنة\s*الثالثة/.test(message)) level = "L3";

  if (level) {
    if (wantsElectives) return String(counts.electives_by_level[level]);
    return String(wantsOffered ? counts.by_level_offered[level] : counts.by_level[level]);
  }

  if (wantsElectives) return String(wantsOffered ? counts.electives_offered : counts.electives_total);
  return String(wantsOffered ? counts.total_offered_courses : counts.total_courses);
}

/** Answers course-list queries directly from dataset.courses using parseCourseListIntent. */
function tryAnswerCourseList(
  message: string,
  dataset: AcademicDataset,
  replyLang: "ar" | "en" | "fr",
  effectiveLanguage: "en" | "fr"
): string | null {
  const intent = parseCourseListIntent(message);
  if (!intent.isCourseListQuery) return null;

  const expectedLevelForSemester = (sem: number): "L1" | "L2" | "L3" =>
    sem <= 2 ? "L1" : sem <= 4 ? "L2" : "L3";

  const courses = dataset.courses
    .filter((c) => {
      if (intent.semester) {
        if (c.semester !== intent.semester) return false;
        if (intent.level && intent.level === expectedLevelForSemester(intent.semester) && c.level !== intent.level) {
          return false;
        }
      } else if (intent.level && c.level !== intent.level) {
        return false;
      }
      if (intent.electivesOnly && c.required) return false;
      if (intent.offeredOnly && !c.offered) return false;
      return true;
    })
    .sort((a, b) => a.semester - b.semester || Number(b.required) - Number(a.required) || a.code.localeCompare(b.code));

  if (courses.length === 0) return null;

  const displayLang: "en" | "fr" = replyLang === "fr" ? "fr" : effectiveLanguage;
  const sourceLabels = Array.from(
    new Set(Array.from(dataset.sourcesById.values()).map((s) => shortenSourceName(s.name)))
  ).join(" · ");

  const scopeAr = intent.semester
    ? `الفصل ${intent.semester}`
    : intent.level === "L1"
      ? "السنة الأولى"
      : intent.level === "L2"
        ? "السنة الثانية"
        : intent.level === "L3"
          ? "السنة الثالثة"
          : "المواد";
  const scopeEn = intent.semester ? `Semester ${intent.semester} (S${intent.semester})` : intent.level ?? "Courses";
  const scopeFr = intent.semester ? `Semestre ${intent.semester} (S${intent.semester})` : intent.level ?? "Cours";

  const lines: string[] = [];
  if (replyLang === "ar") {
    const title = intent.electivesOnly ? `المواد الاختيارية — ${scopeAr}` : `مواد ${scopeAr}`;
    lines.push(`**${title}**`, "");
    lines.push("| الفصل | رمز المادة | اسم المادة | عدد الكريديت | النوع |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const c of courses) {
      const typeLabel = c.required ? "إلزامية" : "اختيارية";
      lines.push(`| \`S${c.semester}\` | \`${c.code}\` | ${c.name[displayLang]} | ${c.credits} | ${typeLabel} |`);
    }
    if (sourceLabels) lines.push("", `*المصادر: ${sourceLabels}*`);
  } else if (replyLang === "fr") {
    const title = intent.electivesOnly ? `Cours optionnels — ${scopeFr}` : `Cours — ${scopeFr}`;
    lines.push(`**${title}**`, "");
    lines.push("| Semestre | Code | Intitulé | Crédits | Type |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const c of courses) {
      const typeLabel = c.required ? "Obligatoire" : "Optionnel";
      lines.push(`| S${c.semester} | \`${c.code}\` | ${c.name.fr} | ${c.credits} | ${typeLabel} |`);
    }
    if (sourceLabels) lines.push("", `*Sources : ${sourceLabels}*`);
  } else {
    const title = intent.electivesOnly ? `Elective Courses — ${scopeEn}` : `Courses — ${scopeEn}`;
    lines.push(`**${title}**`, "");
    lines.push("| Semester | Code | Course Name | Credits | Type |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const c of courses) {
      const typeLabel = c.required ? "Required" : "Elective";
      lines.push(`| S${c.semester} | \`${c.code}\` | ${c.name.en} | ${c.credits} | ${typeLabel} |`);
    }
    if (sourceLabels) lines.push("", `*Sources: ${sourceLabels}*`);
  }

  return lines.join("\n");
}

/** Deterministic grounded reply used if GROQ_API_KEY is missing or Groq is temporarily unavailable. */
function buildDeterministicFallbackReply(
  message: string,
  dataset: AcademicDataset,
  evaluation: EvaluationResult,
  effectiveLanguage: "en" | "fr",
  matchedFaq: OptionalFaqItem[]
): string {
  // 0. Exact digits-only answer for course-count questions
  const countAnswer = tryAnswerCourseCount(message, dataset);
  if (countAnswer !== null) return countAnswer;

  const replyLang = detectReplyLanguage(message, effectiveLanguage);
  const sourcesList = Array.from(new Set(evaluation.sources.map((s) => shortenSourceName(s.name)))).join(" · ");

  // 1. Undocumented topics run BEFORE generic FAQ fallback matching
  if (isUndocumentedTopic(message)) {
    if (replyLang === "ar") {
      return [
        "هذه المعلومات غير محددة أو غير موثّقة حالياً في قاعدة البيانات الرسمية (`Undetermined`).",
        "يُرجى مراجعة مكتب شؤون الطلاب أو إدارة كلية العلوم — الفرع الثالث أو الموقع الرسمي `ul.edu.lb` للحصول على الشروط الدقيقة والمحدّثة.",
      ].join("\n\n");
    }
    if (replyLang === "fr") {
      return [
        "Cette information est actuellement indéterminée / non encore documentée dans la base de données officielle (`Undetermined`).",
        "Veuillez vérifier auprès du bureau des affaires étudiantes / de l'administration de la Faculté des Sciences (Section III) ou sur `ul.edu.lb`.",
      ].join("\n\n");
    }
    return [
      'This information is currently "Undetermined / Not yet documented in the official database".',
      "Please check with Student Affairs, the Faculty of Science (Branch III) administration, or `ul.edu.lb` for official requirements.",
    ].join("\n\n");
  }

  // 2. Direct course-list / semester-course queries (handled BEFORE checking UNDETERMINED evaluation status)
  const courseListAnswer = tryAnswerCourseList(message, dataset, replyLang, effectiveLanguage);
  if (courseListAnswer !== null) return courseListAnswer;

  // 3. Verified FAQ knowledge match (when not an explicit L2/L3 eligibility calculation)
  if (matchedFaq.length > 0 && evaluation.status === "UNDETERMINED") {
    const top = matchedFaq.slice(0, 2);
    const faqLines: string[] = [];
    for (const item of top) {
      if (item.question) faqLines.push(`**${item.question}**`);
      if (item.answer) faqLines.push(item.answer);
      faqLines.push("");
    }
    const faqSources = Array.from(
      new Set(top.map((i) => i.source).filter((s): s is string => Boolean(s)))
    ).join(" · ");
    if (faqSources) {
      faqLines.push(
        replyLang === "ar"
          ? `*المصادر: ${faqSources}*`
          : replyLang === "fr"
            ? `*Sources : ${faqSources}*`
            : `*Sources: ${faqSources}*`
      );
    }
    return faqLines.join("\n").trim();
  }

  const lines: string[] = [];

  // 2. If asking specifically about L3 electives, include offered elective groups as a clean table
  if (asksAboutElectives(message)) {
    const l3Groups = dataset.rules.elective_groups.filter((g) => g.semester === 5 || g.semester === 6);
    if (replyLang === "ar") {
      lines.push("**المواد الاختيارية المطروحة للسنة الثالثة:**");
      lines.push("");
      lines.push("| الفصل | المطلوب | رمز المادة | اسم المادة | عدد الكريديت |");
      lines.push("| --- | --- | --- | --- | --- |");
      for (const g of l3Groups) {
        for (const code of g.offered_codes) {
          const c = dataset.coursesByCode.get(code);
          lines.push(
            `| الفصل ${g.semester} | اختر ${g.choose} | \`${code}\` | ${c ? c.name[effectiveLanguage] : code} | ${c ? c.credits : "-"} |`
          );
        }
      }
      lines.push("");
    } else {
      lines.push(replyLang === "fr" ? "**Cours optionnels offerts en L3 :**" : "**Offered L3 Electives:**");
      lines.push("");
      lines.push(
        replyLang === "fr"
          ? "| Semestre | Choix | Code | Cours | Crédits |"
          : "| Semester | Choose | Code | Course | Credits |"
      );
      lines.push("| --- | --- | --- | --- | --- |");
      for (const g of l3Groups) {
        for (const code of g.offered_codes) {
          const c = dataset.coursesByCode.get(code);
          lines.push(
            `| S${g.semester} | ${g.choose} | \`${code}\` | ${c ? c.name[effectiveLanguage] : code} | ${c ? c.credits : "-"} |`
          );
        }
      }
      lines.push("");
    }
  }

  // 3. Rules Engine evaluation summary
  const statusLabels: Record<EvaluationResult["status"], Record<"ar" | "en" | "fr", string>> = {
    ELIGIBLE_FULL_L3: {
      ar: "مؤهّل لخطة `L3` كاملة",
      en: "Eligible for full L3 plan (`ELIGIBLE_FULL_L3`)",
      fr: "Admissible au plan L3 complet (`ELIGIBLE_FULL_L3`)",
    },
    ELIGIBLE_FULL_L3_WITH_L2: {
      ar: "مؤهّل لخطة `L3` كاملة مع تسجيل مواد `L2` المتبقية أولاً",
      en: "Eligible for full L3 plan + outstanding L2 first (`ELIGIBLE_FULL_L3_WITH_L2`)",
      fr: "Admissible au plan L3 complet + cours L2 restants en premier (`ELIGIBLE_FULL_L3_WITH_L2`)",
    },
    TRANSCRIPT_REVIEW_REQUIRED: {
      ar: "يلزم مراجعة كشف العلامات مع الإدارة",
      en: "Transcript review required (`TRANSCRIPT_REVIEW_REQUIRED`)",
      fr: "Examen du relevé de notes requis (`TRANSCRIPT_REVIEW_REQUIRED`)",
    },
    UNDETERMINED: {
      ar: "غير محدد — يرجى تحديد مواد `L2` المتبقية عليك أو تأكيد عدم وجودها",
      en: "Undetermined — please specify remaining L2 courses or confirm none (`UNDETERMINED`)",
      fr: "Indéterminé — veuillez préciser vos cours L2 restants ou confirmer qu'il n'y en a aucun (`UNDETERMINED`)",
    },
  };

  if (replyLang === "ar") {
    lines.push(`**الحالة:** ${statusLabels[evaluation.status].ar}`);
    lines.push(
      `**أرصدة \`L2\` المتبقية:** \`${evaluation.outstandingL2Credits} / ${evaluation.creditLimitForFullL3}\``
    );
    if (evaluation.recommendedForm) {
      const formLabel = evaluation.formSource ? shortenSourceName(evaluation.formSource.name) : evaluation.recommendedForm;
      lines.push(`**الاستمارة الموصى بها:** \`${formLabel}\``);
    }
    if (evaluation.reasons.length > 0) {
      lines.push("**التفاصيل:**");
      for (const r of evaluation.reasons) lines.push(`- ${r}`);
    }
    if (evaluation.electiveChecks.length > 0) {
      lines.push("**فحص المواد الاختيارية:**");
      for (const c of evaluation.electiveChecks) lines.push(`- ${c.message}`);
    }
    if (sourcesList) lines.push(`\n*المصادر: ${sourcesList}*`);
  } else if (replyLang === "fr") {
    lines.push(`**Statut :** ${statusLabels[evaluation.status].fr}`);
    lines.push(
      `**Crédits L2 restants :** ${evaluation.outstandingL2Credits} / ${evaluation.creditLimitForFullL3}`
    );
    if (evaluation.recommendedForm) {
      const formLabel = evaluation.formSource ? shortenSourceName(evaluation.formSource.name) : evaluation.recommendedForm;
      lines.push(`**Fiche recommandée :** \`${formLabel}\``);
    }
    if (evaluation.reasons.length > 0) {
      lines.push("**Détails :**");
      for (const r of evaluation.reasons) lines.push(`- ${r}`);
    }
    if (evaluation.electiveChecks.length > 0) {
      lines.push("**Vérification des options :**");
      for (const c of evaluation.electiveChecks) lines.push(`- ${c.message}`);
    }
    if (sourcesList) lines.push(`\n*Sources : ${sourcesList}*`);
  } else {
    lines.push(`**Status:** ${statusLabels[evaluation.status].en}`);
    lines.push(
      `**Outstanding L2 Credits:** ${evaluation.outstandingL2Credits} / ${evaluation.creditLimitForFullL3}`
    );
    if (evaluation.recommendedForm) {
      const formLabel = evaluation.formSource ? shortenSourceName(evaluation.formSource.name) : evaluation.recommendedForm;
      lines.push(`**Recommended Form:** \`${formLabel}\``);
    }
    if (evaluation.reasons.length > 0) {
      lines.push("**Details:**");
      for (const r of evaluation.reasons) lines.push(`- ${r}`);
    }
    if (evaluation.electiveChecks.length > 0) {
      lines.push("**Elective Checks:**");
      for (const c of evaluation.electiveChecks) lines.push(`- ${c.message}`);
    }
    if (sourcesList) lines.push(`\n*Sources: ${sourcesList}*`);
  }

  return lines.join("\n");
}

async function callGroqWithModel(
  apiKey: string,
  model: string,
  messages: ChatMessage[]
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);
  try {
    const res = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 450,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      let upstreamMessage = `Groq request failed with status ${res.status}`;
      try {
        const errBody = (await res.json()) as { error?: { message?: string } };
        if (errBody?.error?.message) upstreamMessage = errBody.error.message;
      } catch {
        // ignore non-JSON error bodies
      }
      throw new GroqError(res.status, upstreamMessage);
    }

    const parsed = GroqResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new GroqError(502, "Unexpected response shape from Groq.");
    }
    return stripReasoningTags(parsed.data.choices[0].message.content ?? "");
  } catch (err) {
    if (err instanceof GroqError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new GroqError(504, "Groq request timed out.");
    }
    throw new GroqError(502, "Could not reach the Groq API.");
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(apiKey: string, messages: ChatMessage[]): Promise<string> {
  const primaryModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  try {
    return await callGroqWithModel(apiKey, primaryModel, messages);
  } catch (err) {
    if (
      err instanceof GroqError &&
      primaryModel !== FALLBACK_GROQ_MODEL &&
      (err.status === 400 || err.status === 404 || err.status === 429 || err.status === 503)
    ) {
      return callGroqWithModel(apiKey, FALLBACK_GROQ_MODEL, messages);
    }
    throw err;
  }
}

export async function POST(request: Request) {
  try {
    // 1. Privacy-First Rate Limiting
    const rateLimit = checkRateLimit(request, 10, 60_000);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rateLimit.retryAfterSeconds} seconds before trying again.`,
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = AdvisorRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request payload.",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const {
      message,
      outstandingCourseCodes: uiOutstanding,
      selectedElectiveCodes: uiElectives,
      hasConfirmedL2Status,
      preferredLanguage,
    } = parsed.data;

    const dataset = loadAcademicData();

    // 2. Fast deterministic local extraction (0 LLM calls)
    const extracted = extractLocally(message, dataset);

    // 3. Merge UI selections with extracted entities (avoiding empty-array trap)
    const hasUiOutstandingCourses = (uiOutstanding?.length ?? 0) > 0;
    const hasChatOutstandingInfo =
      extracted.outstandingCourseCodes.length > 0 ||
      extracted.confirmedNoOutstandingL2;

    const hasCompleteInfo =
      hasConfirmedL2Status || hasUiOutstandingCourses || hasChatOutstandingInfo;

    const mergedOutstanding = hasCompleteInfo
      ? Array.from(
          new Set([
            ...(uiOutstanding ?? []),
            ...extracted.outstandingCourseCodes,
          ])
        )
      : undefined;

    const mergedElectives = Array.from(
      new Set([...(uiElectives ?? []), ...extracted.selectedElectiveCodes])
    );

    const effectiveLanguage: "en" | "fr" =
      extracted.explicitFormLanguage !== "none"
        ? extracted.explicitFormLanguage
        : preferredLanguage;

    // 4. Deterministic Rules Engine as the single source of truth
    const evaluation = evaluateRegistration({
      outstandingCourseCodes: mergedOutstanding,
      selectedElectiveCodes:
        mergedElectives.length > 0 ? mergedElectives : undefined,
      preferredLanguage: effectiveLanguage,
      hasCompleteInfo,
    });

    // 5. Match relevant verified FAQ items (skipped for undocumented topics) + single lightweight Groq call + deterministic fallback
    const allFaqItems = loadOptionalFaqKnowledge();
    const matchedFaq = isUndocumentedTopic(message)
      ? []
      : findRelevantFaqItems(message, allFaqItems, 4);

    const apiKey = process.env.GROQ_API_KEY?.trim();
    let reply = "";

    if (apiKey) {
      const systemInstruction = `
You are the official Academic Advisor for Computer Science (Faculty of Science - Section ${dataset.section}, Academic Year ${dataset.academicYear}) at the Lebanese University.

STRICT RULES:
1. Answer ONLY using the OFFICIAL DATA (rules_engine_evaluation, relevant_courses, official_rules, faq_knowledge, and sources) provided below. Understand questions phrased in Arabic, English, French, or Arabizi.
2. NEVER calculate credits yourself or override the RULES ENGINE RESULT; trust it as the single source of truth.
3. NEVER invent or guess unverified transition rules (such as L1-to-L2 promotion thresholds or 42-credit rules), course prerequisites not in the dataset, branch-specific exam schedules, or any unverified internal rule.
4. ONLY treat a topic as undocumented ("Undetermined / Not yet documented in the official database") if it is NOT answered in faq_knowledge or the official dataset; when undocumented, clearly say so and advise checking the branch administration or ul.edu.lb.
5. Reply in the same language as the student's question (Arabic, English, or French; reply in clear Arabic for Arabizi).
6. Always cite the relevant official sources concisely on a single final line starting with "Sources: " (or "المصادر: " in Arabic, "Sources : " in French), separated by " · ", using their short labels or the FAQ item's source field.
7. Be clear, structured, and concise.
8. Follow the exact year-to-semester mapping: L1 = S1–S2 (1st semester = S1, 2nd semester = S2), L2 = S3–S4 (1st semester of L2 = S3, 2nd semester of L2 = S4), L3 = S5–S6 (1st semester of L3 = S5, 2nd semester of L3 = S6). When presenting course lists or comparisons, output a clean, standard GitHub-Flavored Markdown table with short headers and blank lines before and after the table. When replying in Arabic and listing multiple courses or electives, ALWAYS format them as a clean Markdown table ("| الفصل | رمز المادة | اسم المادة | عدد الكريديت | النوع |") instead of mixing long English/French course names and parentheses inline inside Arabic bullet sentences (and never use "عدد الساعات"). When referencing a single course inline inside an Arabic sentence, wrap the course code in backticks (e.g. \`I3350\`) and avoid raw parentheses mixing Arabic and Latin text on the same line.
9. EXCEPTION FOR COURSE COUNT QUESTIONS: Whenever the student asks specifically for the count/number of courses (e.g., "كم مادة", "عدد المواد", "how many courses", "combien de cours"), use course_counts and reply with ONLY the exact number (digits only, e.g. 24), with no extra words, sentences, punctuation, or source lines.
`.trim();

      const compactContext = JSON.stringify({
        rules_engine_evaluation: evaluation,
        course_counts: buildCourseCounts(dataset),
        official_rules: dataset.rules,
        ...(matchedFaq.length > 0 ? { faq_knowledge: matchedFaq } : {}),
        relevant_courses: buildRelevantCourses(
          message,
          dataset,
          mergedOutstanding,
          mergedElectives
        ),
        sources: Array.from(dataset.sourcesById.values()).map((s) => ({
          id: s.id,
          label: shortenSourceName(s.name),
          name: s.name,
        })),
      });

      try {
        reply = await callGroq(apiKey, [
          { role: "system", content: systemInstruction },
          {
            role: "user",
            content: `OFFICIAL DATA:\n${compactContext}\n\nSTUDENT QUESTION:\n${message}`,
          },
        ]);
      } catch (err) {
        // Zero-Logging: log only the technical HTTP status code, never student input
        const statusCode = err instanceof GroqError ? err.status : 500;
        console.error("[advisor] Groq fallback triggered:", statusCode);
        reply = "";
      }
    }

    let usedFallback = false;
    if (!reply) {
      usedFallback = true;
      reply = buildDeterministicFallbackReply(
        message,
        dataset,
        evaluation,
        effectiveLanguage,
        matchedFaq
      );
    }

    return NextResponse.json(
      {
        reply,
        evaluation,
        extractedFromChat: {
          outstandingCourseCodes: extracted.outstandingCourseCodes,
          selectedElectiveCodes: extracted.selectedElectiveCodes,
          confirmedNoOutstandingL2: extracted.confirmedNoOutstandingL2,
        },
        ...(usedFallback ? { fallback: true } : {}),
      },
      {
        status: 200,
        headers: {
          "X-RateLimit-Remaining": String(rateLimit.remaining),
        },
      }
    );
  } catch {
    // Zero-Logging: never log student questions or course data
    console.error("[advisor] Unexpected internal error");
    return NextResponse.json(
      { error: "Failed to contact the AI advisor." },
      { status: 500 }
    );
  }
}
