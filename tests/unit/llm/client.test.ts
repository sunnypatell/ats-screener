import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

import { scoreLLM } from '$engine/llm';

const api = vi.fn<typeof fetch>();
beforeEach(() => {
	api.mockReset();
	vi.stubGlobal('fetch', api);
});
afterEach(() => vi.unstubAllGlobals());

const reply = (body: unknown, init?: ResponseInit) =>
	api.mockResolvedValueOnce(Response.json(body, init));

// the scanner branches on status: ok shows it, cancelled does nothing, the rest go rule-based
describe('scoreLLM: outcome', () => {
	it('reports rate limiting with the retry hint, from the body or the header', async () => {
		reply({ retryAfter: 42 }, { status: 429 });
		expect(await scoreLLM('cv')).toEqual({ status: 'rate_limited', retryAfterSec: 42 });
		reply({}, { status: 429, headers: { 'Retry-After': '7' } });
		expect(await scoreLLM('cv')).toEqual({ status: 'rate_limited', retryAfterSec: 7 });
	});

	it('is an error on a 503, a network failure or a reply without results', async () => {
		reply({ fallback: true }, { status: 503 });
		expect(await scoreLLM('cv')).toEqual({ status: 'error' });
		api.mockRejectedValueOnce(new TypeError('failed to fetch'));
		expect(await scoreLLM('cv')).toEqual({ status: 'error' });
		reply({ results: 'none' });
		expect(await scoreLLM('cv')).toEqual({ status: 'error' });
	});

	it('is cancelled, not failed, when the caller aborts mid-flight', async () => {
		api.mockImplementationOnce(
			(_, init) =>
				new Promise((_, reject) =>
					init!.signal!.addEventListener('abort', () =>
						reject(new DOMException('aborted', 'AbortError'))
					)
				)
		);
		const scan = new AbortController();
		const pending = scoreLLM('cv', undefined, { signal: scan.signal });
		scan.abort();
		expect(await pending).toEqual({ status: 'cancelled' });
	});
});

describe('scoreLLM: request', () => {
	it('trims text over the api caps, which the route would answer with a 400', async () => {
		reply({ results: [] });
		await scoreLLM('r'.repeat(50_001), 'j'.repeat(20_001));
		const sent = JSON.parse(String(api.mock.calls[0][1]!.body));
		expect(sent.resumeText).toHaveLength(50_000);
		expect(sent.jobDescription).toHaveLength(20_000);
		reply({ results: [] });
		await scoreLLM('cv');
		expect(JSON.parse(String(api.mock.calls[1][1]!.body))).toEqual({
			mode: 'full-score',
			resumeText: 'cv'
		});
	});
});

describe('scoreLLM: normalization', () => {
	it('makes a sloppy reply safe to render', async () => {
		reply({
			_provider: 'p',
			results: [
				{
					system: 'SAP SuccessFactors',
					overallScore: 140.4,
					passesFilter: 1,
					breakdown: { formatting: { score: '88', issues: ['tables', 3, null] } },
					suggestions: ['plain', { summary: 's', impact: 'urgent' }, { no: 'summary' }, 7]
				}
			]
		});
		const res = await scoreLLM('cv');
		if (res.status !== 'ok') throw new Error(res.status);
		expect(res.provider).toBe('p');
		expect(res.results[0]).toEqual({
			system: 'SuccessFactors',
			vendor: 'Unknown',
			overallScore: 100,
			passesFilter: true,
			breakdown: {
				formatting: { score: 88, issues: ['tables'], details: [] },
				keywordMatch: { score: 0, matched: [], missing: [], synonymMatched: [] },
				sections: { score: 0, present: [], missing: [] },
				experience: {
					score: 0,
					quantifiedBullets: 0,
					totalBullets: 0,
					actionVerbCount: 0,
					highlights: []
				},
				education: { score: 0, notes: [] }
			},
			suggestions: ['plain', { summary: 's', details: [], impact: 'medium', platforms: [] }]
		});
	});
});
