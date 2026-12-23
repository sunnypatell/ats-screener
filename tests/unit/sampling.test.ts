import { afterEach, describe, expect, it, vi } from 'vitest';
import { djb2, parseSampleRate, shouldSample } from '$lib/sampling';

describe('djb2', () => {
	it('is deterministic for identical input', () => {
		expect(djb2('hello')).toBe(djb2('hello'));
	});

	it('produces different hashes for different input', () => {
		expect(djb2('hello')).not.toBe(djb2('world'));
	});

	it('returns an unsigned 32-bit integer', () => {
		const h = djb2('a long enough string with mixed contents 12345!@#');
		expect(h).toBeGreaterThanOrEqual(0);
		expect(h).toBeLessThan(2 ** 32);
		expect(Number.isInteger(h)).toBe(true);
	});
});

describe('shouldSample', () => {
	it('returns true for rate >= 1', () => {
		expect(shouldSample('seed', 1)).toBe(true);
		expect(shouldSample('seed', 1.5)).toBe(true);
	});

	it('returns false for rate <= 0', () => {
		expect(shouldSample('seed', 0)).toBe(false);
		expect(shouldSample('seed', -0.1)).toBe(false);
	});

	it('returns false for non-finite rate', () => {
		// non-finite includes both NaN and Infinity. fail-closed (drop) is the
		// safer default for a metric that controls cost.
		expect(shouldSample('seed', NaN)).toBe(false);
		expect(shouldSample('seed', Infinity)).toBe(false);
	});

	it('is deterministic for identical seed and rate', () => {
		const a = shouldSample('user-123:2026-04-25T12:00:00Z', 0.1);
		const b = shouldSample('user-123:2026-04-25T12:00:00Z', 0.1);
		expect(a).toBe(b);
	});

	it('approximates the requested rate over many distinct seeds', () => {
		// over 10k distinct seeds, the empirical sampling rate should land
		// within a generous tolerance of the configured rate. tolerance is
		// loose enough that a flake here means a real distribution problem.
		const rate = 0.1;
		const trials = 10_000;
		let hits = 0;
		for (let i = 0; i < trials; i++) {
			if (shouldSample(`user-${i}:event`, rate)) hits++;
		}
		const empirical = hits / trials;
		expect(empirical).toBeGreaterThan(rate - 0.03);
		expect(empirical).toBeLessThan(rate + 0.03);
	});
});

describe('parseSampleRate', () => {
	it('falls back to 1 on missing input', () => {
		expect(parseSampleRate(undefined)).toBe(1);
		expect(parseSampleRate('')).toBe(1);
	});

	it('falls back to 1 on garbage input', () => {
		expect(parseSampleRate('abc')).toBe(1);
		expect(parseSampleRate('NaN')).toBe(1);
	});

	it('clamps to [0, 1]', () => {
		expect(parseSampleRate('-0.2')).toBe(0);
		expect(parseSampleRate('2.0')).toBe(1);
	});

	it('parses valid decimal strings in range', () => {
		expect(parseSampleRate('0.1')).toBe(0.1);
		expect(parseSampleRate('0.5')).toBe(0.5);
		expect(parseSampleRate('1')).toBe(1);
		expect(parseSampleRate('0')).toBe(0);
	});

	// error-reporter and web-vitals default to 5%. `parseSampleRate(x) || 0.05` reported
	// from every client when unset (1 is truthy) and could never be switched off (0 is not)
	it('falls back to the caller default when unset, but keeps an explicit 0', () => {
		expect(parseSampleRate(undefined, 0.05)).toBe(0.05);
		expect(parseSampleRate('', 0.05)).toBe(0.05);
		expect(parseSampleRate('abc', 0.05)).toBe(0.05);
		expect(parseSampleRate('0', 0.05)).toBe(0);
	});
});

// each report is a function invocation on a free tier, so volume has to stay bounded per page load
describe('client reporters', () => {
	const post = vi.fn(async (_url: string, _init: RequestInit) => new Response());
	const listeners = new Map<string, (event: unknown) => void>();
	const observers = new Map<string, (list: unknown) => void>();
	const location = { href: 'http://localhost/' };

	const pageLoad = async (roll: number) => {
		vi.resetModules();
		listeners.clear();
		observers.clear();
		location.href = 'http://localhost/';
		vi.doMock('$app/environment', () => ({ browser: true }));
		vi.doMock('$env/dynamic/public', () => ({ env: {} }));
		vi.spyOn(Math, 'random').mockReturnValue(roll);
		const addEventListener = (type: string, cb: (event: unknown) => void) =>
			void listeners.set(type, cb);
		vi.stubGlobal('window', { addEventListener, location, navigator: { userAgent: 'ua' } });
		vi.stubGlobal('document', { addEventListener, visibilityState: 'visible' });
		vi.stubGlobal('navigator', {});
		vi.stubGlobal('fetch', post);
		vi.stubGlobal(
			'PerformanceObserver',
			class {
				constructor(private cb: (list: unknown) => void) {}
				observe({ type }: { type: string }) {
					observers.set(type, this.cb);
				}
			}
		);
		(await import('$lib/error-reporter')).installErrorReporter();
		(await import('$lib/web-vitals')).installWebVitals();
	};

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('leave 95% of page loads alone', async () => {
		await pageLoad(0.05);
		expect(listeners.size + observers.size).toBe(0);
	});

	it('send a looping error once and stop at 10 distinct ones', async () => {
		await pageLoad(0.049);
		const raise = (message: string) => listeners.get('error')!({ message });
		for (let i = 0; i < 100; i++) raise('loop');
		expect(post).toHaveBeenCalledTimes(1);
		for (let i = 0; i < 100; i++) raise(`distinct ${i}`);
		expect(post).toHaveBeenCalledTimes(10);
	});

	it('send one vitals report, for the page that was loaded', async () => {
		await pageLoad(0.049);
		observers.get('largest-contentful-paint')!({ getEntries: () => [{ startTime: 1800 }] });
		location.href = 'http://localhost/scanner';
		listeners.get('pagehide')!({});
		listeners.get('pagehide')!({});
		expect(post).toHaveBeenCalledTimes(1);
		expect(JSON.parse(String(post.mock.calls[0][1].body))).toMatchObject({
			lcp: 1800,
			url: 'http://localhost/'
		});
	});
});
