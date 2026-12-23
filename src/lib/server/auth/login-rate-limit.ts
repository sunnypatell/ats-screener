// per-IP failed-login lockout, mirroring api/analyze/rate-limiter.ts: in-memory
// Map, throttled O(n) cleanup, dies with the instance. single-node self-host is
// the target, so per-instance state is acceptable (documented). attempts still
// waiting for the directory hold a try, so parallel guesses can't slip past; a
// successful sign-in resets the counter and a directory fault doesn't count.
//
// kept separate from the analyze rate-limiter so the scan hot path is untouched.

interface LoginRecord {
	count: number;
	pending: number;
	firstAt: number;
	lockedUntil: number;
}

const failures = new Map<string, LoginRecord>();
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60_000; // rolling window in which failures accumulate
const LOCKOUT_MS = 15 * 60_000; // lockout duration once MAX_FAILS is reached
const PENDING_RETRY_SEC = 10; // when the tries left are only held, not failed
const MAX_MAP_SIZE = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;
let lastCleanupAt = 0;

export type LoginGate = { allowed: true } | { allowed: false; retryAfterSec: number };

function cleanup(now: number): void {
	if (failures.size <= MAX_MAP_SIZE || now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
	for (const [ip, rec] of failures) {
		if (now > rec.lockedUntil && now - rec.firstAt > WINDOW_MS) failures.delete(ip);
	}
	lastCleanupAt = now;
}

export function checkLoginRateLimit(ip: string): LoginGate {
	const now = Date.now();
	cleanup(now);
	const rec = failures.get(ip);
	if (rec && now < rec.lockedUntil) {
		return { allowed: false, retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000) };
	}
	if (rec && rec.pending > 0 && rec.count + rec.pending >= MAX_FAILS) {
		return { allowed: false, retryAfterSec: PENDING_RETRY_SEC };
	}
	return { allowed: true };
}

// starts a fresh window if there's no record or the previous one has aged out
function currentRecord(ip: string, now: number): LoginRecord {
	let rec = failures.get(ip);
	if (!rec || now - rec.firstAt > WINDOW_MS) {
		rec = { count: 0, pending: rec?.pending ?? 0, firstAt: now, lockedUntil: 0 };
		failures.set(ip, rec);
	}
	return rec;
}

export function beginLoginAttempt(ip: string): void {
	currentRecord(ip, Date.now()).pending += 1;
}

export function recordLoginFailure(ip: string): void {
	const now = Date.now();
	const rec = currentRecord(ip, now);
	rec.pending = Math.max(0, rec.pending - 1);
	rec.count += 1;
	if (rec.count >= MAX_FAILS) rec.lockedUntil = now + LOCKOUT_MS;
}

// ends an attempt whose password was never judged; a reset would erase real failures too
export function dropLoginAttempt(ip: string): void {
	const rec = failures.get(ip);
	if (rec) rec.pending = Math.max(0, rec.pending - 1);
}

export function resetLoginRateLimit(ip: string): void {
	failures.delete(ip);
}

// exported so tests can drive the limiter without magic numbers
export const LOGIN_RATE_LIMIT_CONFIG = { MAX_FAILS, WINDOW_MS, LOCKOUT_MS } as const;
