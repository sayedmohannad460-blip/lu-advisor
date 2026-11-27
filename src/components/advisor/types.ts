import type { Course, ElectiveGroup } from "@/data/schema";
import type { EvaluationResult, EvaluationStatus } from "@/lib/rules/engine";

export type { Course, ElectiveGroup, EvaluationResult, EvaluationStatus };

export type Lang = "ar" | "en" | "fr";
export type ApiLang = "en" | "fr";
export type Year = "L1" | "L2" | "L3";
export type ChatRole = "user" | "assistant" | "error";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
}

export interface SessionState {
  activeYear: Year;
  selectedL2Codes: string[];
  selectedElectiveCodes: string[];
  preferredLanguage: Lang;
  hasConfirmedL2: boolean;
  messages: ChatMessage[];
  evaluation: EvaluationResult | null;
}
