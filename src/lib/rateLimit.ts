interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

// ملح عشوائي مؤقت بالذاكرة فقط (يتغيّر مع كل تشغيل للسيرفر) لضمان عدم الاحتفاظ بأي IP خام
const EPHEMERAL_SALT = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const store = new Map<string, RateLimitEntry>();

function hashKey(raw: string): string {
  const input = `${EPHEMERAL_SALT}:${raw}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function getClientIdentifier(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const raw =
    forwarded?.split(",")[0]?.trim() || realIp?.trim() || "local-session";
  return hashKey(raw);
}

export function checkRateLimit(
  request: Request,
  limit = 10,
  windowMs = 60_000
): RateLimitResult {
  const now = Date.now();

  // تنظيف تلقائي للذاكرة من السجلات المنتهية لمنع أي تسرب بالذاكرة
  if (store.size > 500) {
    store.forEach((entry, key) => {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    });
  }

  const key = getClientIdentifier(request);
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: 0,
    };
  }

  if (existing.count >= limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: 0,
  };
}