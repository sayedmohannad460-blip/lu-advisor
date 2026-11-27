import type { Dict } from "./i18n";
import type {
  ApiLang,
  ChatMessage,
  EvaluationResult,
  Lang,
  SessionState,
  Year,
} from "./types";

export function toApiLang(lang: Lang): ApiLang {
  return lang === "fr" ? "fr" : "en";
}

export const SESSION_KEY = "lu-cs-advisor:session:v1";
export const MAX_MESSAGE_LENGTH = 1500;
export const MAX_STORED_MESSAGES = 60;

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function hasArabic(text: string): boolean {
  return ARABIC_RE.test(text);
}

export function textDir(text: string): "rtl" | "ltr" {
  return hasArabic(text) ? "rtl" : "ltr";
}

export function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const STATUSES = new Set([
  "ELIGIBLE_FULL_L3",
  "ELIGIBLE_FULL_L3_WITH_L2",
  "TRANSCRIPT_REVIEW_REQUIRED",
  "UNDETERMINED",
]);

export function isEvaluationResult(value: unknown): value is EvaluationResult {
  if (!value || typeof value !== "object") return false;
  const o = value as Record<string, unknown>;
  return (
    typeof o.status === "string" &&
    STATUSES.has(o.status) &&
    typeof o.outstandingL2Credits === "number" &&
    typeof o.creditLimitForFullL3 === "number" &&
    Array.isArray(o.reasons) &&
    Array.isArray(o.sources) &&
    Array.isArray(o.electiveChecks) &&
    Array.isArray(o.outstandingL2Courses) &&
    Array.isArray(o.unknownCourseCodes) &&
    Array.isArray(o.notOfferedSelectedCourses)
  );
}

/** Turns a non-OK API response into a clear, localized message (never throws). */
export async function describeHttpError(res: Response, t: Dict): Promise<string> {
  let serverMessage: string | undefined;
  let retryAfter: number | undefined;
  try {
    const data: unknown = await res.json();
    if (data && typeof data === "object") {
      const o = data as Record<string, unknown>;
      if (typeof o.error === "string") serverMessage = o.error;
      if (typeof o.retryAfterSeconds === "number") retryAfter = o.retryAfterSeconds;
    }
  } catch {
    // body was not JSON — fall back to status-based message
  }
  if (retryAfter === undefined) {
    const header = Number(res.headers.get("Retry-After"));
    if (Number.isFinite(header) && header > 0) retryAfter = header;
  }

  let base: string;
  switch (res.status) {
    case 429:
      return t.errors.rateLimit(retryAfter);
    case 400:
      base = t.errors.badRequest;
      break;
    case 500:
      base = t.errors.server;
      break;
    case 502:
      base = t.errors.upstream;
      break;
    case 503:
      base = t.errors.unavailable;
      break;
    default:
      base = t.errors.generic(res.status);
  }
  return serverMessage ? `${base}\n${t.errors.details}: ${serverMessage}` : base;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function isChatMessage(v: unknown): v is ChatMessage {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.content === "string" &&
    typeof o.createdAt === "number" &&
    (o.role === "user" || o.role === "assistant" || o.role === "error")
  );
}

/** Defensive parser for the sessionStorage snapshot. */
export function parseSession(
  raw: string,
  validL2: Set<string>,
  validElectives: Set<string>
): Partial<SessionState> | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  const out: Partial<SessionState> = {};

  if (o.activeYear === "L1" || o.activeYear === "L2" || o.activeYear === "L3") {
    out.activeYear = o.activeYear as Year;
  }
  if (isStringArray(o.selectedL2Codes)) {
    out.selectedL2Codes = o.selectedL2Codes.filter((c) => validL2.has(c));
  }
  if (isStringArray(o.selectedElectiveCodes)) {
    out.selectedElectiveCodes = o.selectedElectiveCodes.filter((c) => validElectives.has(c));
  }
  if (o.preferredLanguage === "ar" || o.preferredLanguage === "en" || o.preferredLanguage === "fr") {
    out.preferredLanguage = o.preferredLanguage as Lang;
  }
  if (typeof o.hasConfirmedL2 === "boolean") out.hasConfirmedL2 = o.hasConfirmedL2;
  if (Array.isArray(o.messages)) {
    out.messages = o.messages.filter(isChatMessage).slice(-MAX_STORED_MESSAGES);
  }
  if (o.evaluation === null || isEvaluationResult(o.evaluation)) {
    out.evaluation = (o.evaluation as EvaluationResult | null) ?? null;
  }
  return out;
}
