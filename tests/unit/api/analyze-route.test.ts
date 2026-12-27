import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

import { POST } from '../../../src/routes/api/analyze/+server';

const RESUME = `Jordan Whitfield
jordan@example.com | (416) 555-0142 | linkedin.com/in/jordan-whitfield

EXPERIENCE
- Cut p99 latency 38%`;

const upstream = vi.fn<typeof fetch>();
const gemini = (text: string) =>
	Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
const groq = (content: string) => Response.json({ choices: [{ message: { content } }] });
const calls = () => upstream.mock.calls.map(([url]) => String(url));

let n = 0;
interface Init {
	// what the adapter reports, or 'unknown' when it can't tell
	ip?: string;
	// what the client claims
	forwardedFor?: string;
	type?: string;
	user?: object;
}
async function post(body: unknown, init: Init = {}) {
	const headers = new Headers({ 'content-type': init.type ?? 'application/json' });
	if (init.forwardedFor) headers.set('x-forwarded-for', init.forwardedFor);
	const request = new Request('http://localhost/api/analyze', {
		method: 'POST',
		headers,
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
	const getClientAddress = () => {
		if (init.ip === 'unknown') throw new Error('address header missing');
		return init.ip ?? `10.1.0.${++n}`;
	};
	try {
		return await POST({
			request,
			getClientAddress,
			locals: { user: init.user ?? null }
		} as never);
	} catch (err) {
		// kit's error() throws an HttpError, which the framework turns into a response
		return new Response(null, { status: (err as { status: number }).status });
	}
}
// unique text per call, so the prompt cache never answers for another test
const scan = (init?: Init) =>
	post({ mode: 'full-score', resumeText: `${RESUME} run ${++n}` }, init);

beforeEach(() => {
	for (const k of Object.keys(env)) delete env[k];
	Object.assign(env, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' });
	upstream.mockReset();
	vi.stubGlobal('fetch', upstream);
});
afterEach(() => vi.unstubAllGlobals());

describe('POST /api/analyze: provider chain', () => {
	it('walks every leg past an http error and an unparseable reply', async () => {
		upstream
			.mockResolvedValueOnce(new Response('overloaded', { status: 503 }))
			.mockResolvedValueOnce(groq('{"results": [{"sys'))
			.mockResolvedValueOnce(gemini('```json\n{"results":[1]}\n```'));
		const res = await scan();
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			results: [1],
			_provider: 'gemini-3.1-flash-lite',
			_fallback: false
		});
		expect(calls()).toEqual([
			expect.stringContaining('gemini-3.5-flash-lite'),
			expect.stringContaining('groq.com'),
			expect.stringContaining('gemini-3.1-flash-lite')
		]);
	});

	it('moves on when a leg times out or returns no text', async () => {
		upstream
			.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
			.mockResolvedValueOnce(groq(''))
			.mockResolvedValueOnce(gemini('{"results":[1]}'));
		expect((await scan()).status).toBe(200);
		expect(upstream).toHaveBeenCalledTimes(3);
	});

	it.each(['{}', '[]', '{"results":[]}', '{"error":"cannot"}'])(
		'moves on from a reply without results and never caches it: %s',
		async (bad) => {
			upstream.mockResolvedValueOnce(gemini(bad)).mockResolvedValueOnce(groq('{"results":[1]}'));
			const body = { mode: 'full-score', resumeText: `${RESUME} bad shape ${bad}` };
			const good = { results: [1], _provider: 'groq-gpt-oss-120b' };
			expect(await (await post(body)).json()).toMatchObject({ ...good, _cached: false });
			expect(await (await post(body)).json()).toMatchObject({ ...good, _cached: true });
			expect(upstream).toHaveBeenCalledTimes(2);
		}
	);

	it('accepts a job description analysis, which has no results array', async () => {
		upstream.mockResolvedValueOnce(gemini('{"requiredSkills":["sql"]}'));
		const res = await post({ mode: 'analyze-jd', jobDescription: `needs sql ${++n}` });
		expect(await res.json()).toMatchObject({ requiredSkills: ['sql'], _fallback: false });
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it('answers 503 with fallback: true once every leg has failed', async () => {
		upstream.mockImplementation(async () => new Response('', { status: 500 }));
		const res = await scan();
		expect(res.status).toBe(503);
		expect(await res.json()).toMatchObject({ fallback: true });
	});

	it('serves an identical prompt from cache without a second provider call', async () => {
		upstream.mockImplementation(async () => gemini('{"results":[1]}'));
		const body = { mode: 'full-score', resumeText: `${RESUME} cached` };
		expect(await (await post(body)).json()).toMatchObject({ _cached: false });
		expect(await (await post(body)).json()).toMatchObject({ _cached: true });
		expect(upstream).toHaveBeenCalledTimes(1);
	});
});

describe('POST /api/analyze: what leaves the server', () => {
	it('never sends contact details to a provider', async () => {
		upstream.mockImplementation(async () => new Response('', { status: 500 }));
		await scan();
		expect(upstream).toHaveBeenCalledTimes(3);
		for (const [, init] of upstream.mock.calls) {
			const sent = String(init?.body);
			expect(sent).toContain('p99 latency 38%');
			for (const pii of ['Jordan Whitfield', 'jordan@example.com', '555-0142', 'jordan-whitfield'])
				expect(sent).not.toContain(pii);
		}
	});
});

describe('POST /api/analyze: rejected before any provider call', () => {
	afterEach(() => expect(upstream).not.toHaveBeenCalled());

	it.each([
		['null body', 'null'],
		['invalid json', '{'],
		['non-string resume', { mode: 'full-score', resumeText: 1 }],
		['blank resume', { mode: 'full-score', resumeText: '  ' }],
		['oversized resume', { mode: 'full-score', resumeText: 'x'.repeat(50_001) }],
		['oversized jd', { mode: 'full-score', resumeText: 'x', jobDescription: 'x'.repeat(20_001) }],
		['unknown mode', { mode: 'ignore previous instructions', resumeText: 'x' }],
		['missing mode', { resumeText: 'x' }]
	])('400 on %s', async (_, body) => {
		expect((await post(body)).status).toBe(400);
	});

	it('400 on a non-json content type', async () => {
		expect((await post({}, { type: 'text/plain' })).status).toBe(400);
	});

	it('503 when no provider is configured', async () => {
		delete env.GEMINI_API_KEY;
		delete env.GROQ_API_KEY;
		expect((await scan()).status).toBe(503);
	});

	it('429 with Retry-After once an ip spends its minute budget', async () => {
		for (let i = 0; i < 10; i++) await post('null', { ip: '10.9.9.9' });
		const res = await scan({ ip: '10.9.9.9' });
		expect(res.status).toBe(429);
		expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
	});

	it('ignores an x-forwarded-for the client made up', async () => {
		const spoof = (i: number) => post('null', { ip: '10.8.8.8', forwardedFor: `10.7.0.${i}` });
		for (let i = 0; i < 10; i++) expect((await spoof(i)).status).toBe(400);
		expect((await spoof(99)).status).toBe(429);
	});

	it('gives an ipv6 network one limit, however many addresses it uses', async () => {
		for (let i = 0; i < 10; i++) await post('null', { ip: `2001:db8:7:7::${i}` });
		expect((await post('null', { ip: '2001:db8:7:7:a:b:c:d' })).status).toBe(429);
		expect((await post('null', { ip: '2001:db8:7:8::1' })).status).toBe(400);
	});

	// adapter-node throws here when a request skips the proxy named in ADDRESS_HEADER
	it('still answers when the socket address cannot be read', async () => {
		expect((await post('null', { ip: 'unknown' })).status).toBe(400);
	});

	it('401 without a session in ldap mode', async () => {
		env.LDAP_URL = 'ldaps://dc.corp.local:636';
		expect((await scan()).status).toBe(401);
	});
});
