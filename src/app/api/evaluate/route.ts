import { NextResponse } from "next/server";
import { z } from "zod";
import { evaluateRegistration } from "@/lib/rules/engine";

// التحقق من صحة المدخلات وحماية السيرفر من الطلبات الضخمة أو الخاطئة
const EvaluateRequestSchema = z.object({
  outstandingCourseCodes: z
    .array(z.string().trim().min(1).max(20))
    .max(30)
    .optional(),
  selectedElectiveCodes: z
    .array(z.string().trim().min(1).max(20))
    .max(20)
    .optional(),
  preferredLanguage: z.enum(["en", "fr"]).default("en"),
  hasCompleteInfo: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400 }
      );
    }

    const parsed = EvaluateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request payload.",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    // استدعاء محرك القواعد بدون حفظ أو طباعة أي بيانات للطالب (Privacy-First)
    const result = evaluateRegistration(parsed.data);

    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Internal server error while evaluating registration rules." },
      { status: 500 }
    );
  }
}