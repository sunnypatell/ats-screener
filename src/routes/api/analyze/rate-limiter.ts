// per-IP in-memory rate limiter
// dies with the instance (no distributed lock). on the hosted app a vercel firewall rule
// caps each IP across instances
// upgrade path: swap the Maps for a kv-backed adapter without changing the public API

const rateLimits = new Map<string, { count: number; resetAt: number }>();
const dailyLimits = new Map<string, { count: number; resetAt: number }>();
const MAX_RPM = 10;
const MAX_RPD = 200;
// expired entries go within this interval of the next scan. the privacy notice says an ip is
// kept for up to a day, and walking the maps on every request would be O(n)
const CLEANUP_INTERVAL_MS = 30_000;
// bounds memory when a flood of addresses arrives between cleanups
const MAX_TRACKED = 50_000;
let lastCleanupAt = 0;

// in-memory counters surfaced by /api/admin/rate-limit-stats. zero storage,
// per-instance only (lost on cold start), but enough to spot abuse patterns
// in the hot loop without paying for any external observability service.
const stats = {
	totalChecks: 0,
	totalAllowed: 0,
	totalBlockedMinute: 0,
	totalBlockedDaily: 0,
	startedAt: Date.now()
};

export type RateLimitResult =
	{ allowed: true } | { allowed: false; reason: 'minute' | 'daily'; retryAfterSec: number };

// maps iterate in insertion order, so the first key is the oldest window
function track(limits: typeof rateLimits, ip: string, resetAt: number): void {
	limits.delete(ip);
	if (limits.size >= MAX_TRACKED) limits.delete(limits.keys().next().value!);
	limits.set(ip, { count: 1, resetAt });
}

export function checkRateLimit(ip: string): RateLimitResult {
	stats.totalChecks += 1;
	const now = Date.now();

	if (now - lastCleanupAt > CLEANUP_INTERVAL_MS) {
		for (const limits of [rateLimits, dailyLimits]) {
			for (const [key, val] of limits) if (now > val.resetAt) limits.delete(key);
		}
		lastCleanupAt = now;
	}

	// check both windows BEFORE incrementing, so a daily-limit failure
	// doesn't also consume a minute slot
	const minute = rateLimits.get(ip);
	if (minute && now < minute.resetAt && minute.count >= MAX_RPM) {
		stats.totalBlockedMinute += 1;
		return {
			allowed: false,
			reason: 'minute',
			retryAfterSec: Math.ceil((minute.resetAt - now) / 1000)
		};
	}

	const day = dailyLimits.get(ip);
	if (day && now < day.resetAt && day.count >= MAX_RPD) {
		stats.totalBlockedDaily += 1;
		return {
			allowed: false,
			reason: 'daily',
			retryAfterSec: Math.ceil((day.resetAt - now) / 1000)
		};
	}

	// both windows have headroom - increment both
	if (minute && now < minute.resetAt) minute.count++;
	else track(rateLimits, ip, now + 60_000);

	if (day && now < day.resetAt) day.count++;
	else track(dailyLimits, ip, now + 86_400_000);

	stats.totalAllowed += 1;
	return { allowed: true };
}

// observability surface for /api/admin/rate-limit-stats. returns the
// in-process counters plus current map sizes so an admin can spot abuse
// patterns without paying for external observability tooling. per-instance
// only (lost on cold start), so this is best-effort, not authoritative.
export function getRateLimitStats() {
	return {
		startedAt: new Date(stats.startedAt).toISOString(),
		uptimeSec: Math.round((Date.now() - stats.startedAt) / 1000),
		totalChecks: stats.totalChecks,
		totalAllowed: stats.totalAllowed,
		totalBlockedMinute: stats.totalBlockedMinute,
		totalBlockedDaily: stats.totalBlockedDaily,
		minuteMapSize: rateLimits.size,
		dailyMapSize: dailyLimits.size,
		config: { maxRpm: MAX_RPM, maxRpd: MAX_RPD }
	};
}

// exported constants so tests can drive the limiter without magic numbers
export const RATE_LIMIT_CONFIG = {
	MAX_RPM,
	MAX_RPD,
	MAX_TRACKED
} as const;
