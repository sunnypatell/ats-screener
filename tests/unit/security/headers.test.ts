import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { handle } from '../../../src/hooks.server';
import { resolveLdapConfig } from '../../../src/lib/server/auth/config';
import { makeSessionPayload, signSession } from '../../../src/lib/server/auth/session';

type Preload = (input: { type: string; path: string }) => boolean;

async function run(url: string, init: { response?: Response; cookie?: string } = {}) {
	let preload: Preload = () => false;
	const event = {
		url: new URL(url),
		locals: {} as { user?: unknown },
		cookies: { get: () => init.cookie }
	};
	const response = await handle({
		event,
		resolve: async (_: unknown, opts: { preload: Preload }) => {
			preload = opts.preload;
			return init.response ?? new Response('ok');
		}
	} as never);
	return { headers: response.headers, user: event.locals.user, preload };
}

beforeEach(() => {
	for (const k of Object.keys(env)) delete env[k];
});

describe('security headers', () => {
	it('sets every header on an https response', async () => {
		const { headers } = await run('https://ats.example/');
		expect(Object.fromEntries(headers)).toMatchObject({
			// 2 years is the chrome preload-list minimum
			'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
			'referrer-policy': 'strict-origin-when-cross-origin',
			'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
			'x-content-type-options': 'nosniff',
			'x-frame-options': 'DENY',
			// plain same-origin would cut window.opener and break firebase signInWithPopup
			'cross-origin-opener-policy': 'same-origin-allow-popups',
			'cross-origin-resource-policy': 'same-origin',
			'x-dns-prefetch-control': 'on',
			'x-permitted-cross-domain-policies': 'none',
			'content-security-policy-report-only': expect.stringContaining('report-uri /api/csp-report')
		});
	});

	it('withholds hsts on http, so localhost is not pinned to https', async () => {
		const { headers } = await run('http://localhost:5173/');
		expect(headers.has('strict-transport-security')).toBe(false);
		expect(headers.get('x-frame-options')).toBe('DENY');
	});

	it('keeps a header the route already set (the og image needs cross-origin corp)', async () => {
		const response = new Response('png', {
			headers: { 'Cross-Origin-Resource-Policy': 'cross-origin' }
		});
		const { headers } = await run('https://ats.example/api/og', { response });
		expect(headers.get('cross-origin-resource-policy')).toBe('cross-origin');
	});

	it('leaves the csp off its own report endpoint', async () => {
		const { headers } = await run('https://ats.example/api/csp-report');
		expect(headers.has('content-security-policy-report-only')).toBe(false);
	});

	// source check: rendering needs @vercel/og's wasm. both the cached and fresh paths must opt out
	it('/api/og opts out of same-origin corp on both response paths', () => {
		const og = readFileSync(join(process.cwd(), 'src/routes/api/og/+server.ts'), 'utf-8');
		expect(og.match(/'Cross-Origin-Resource-Policy': 'cross-origin'/g)?.length).toBe(2);
	});
});

describe('cdn caching of page html', () => {
	const page = (status = 200) =>
		new Response('<html>', { status, headers: { 'x-sveltekit-page': 'true' } });
	const cdn = async (response: Response) =>
		(await run('https://ats.example/', { response })).headers.get('vercel-cdn-cache-control');

	it('lets the cdn keep a page, and nothing but a page', async () => {
		expect(await cdn(page())).toBe('public, max-age=86400, stale-while-revalidate=86400');
		expect(await cdn(page(404))).toBeNull();
		expect(await cdn(new Response('{}'))).toBeNull();
	});

	// the html carries the signed-in user there, so a shared copy would leak one to the next
	it('never does so in ldap mode', async () => {
		env.LDAP_URL = 'ldaps://dc.corp.local:636';
		expect(await cdn(page())).toBeNull();
	});
});

describe('preloads', () => {
	it('adds the latin text font to the js and css kit preloads by default', async () => {
		const { preload } = await run('https://ats.example/');
		const font = (path: string) => preload({ type: 'font', path });
		expect(preload({ type: 'js', path: 'a.js' })).toBe(true);
		expect(preload({ type: 'css', path: 'a.css' })).toBe(true);
		expect(preload({ type: 'asset', path: './_app/immutable/assets/a.png' })).toBe(false);
		expect(font('./_app/immutable/assets/geist-latin.B1x_2.woff2')).toBe(true);
		expect(font('./_app/immutable/assets/geist-latin-ext.B1x_2.woff2')).toBe(false);
		expect(font('./_app/immutable/assets/geist-mono-latin.B1x_2.woff2')).toBe(false);
	});
});

describe('ldap session cookie', () => {
	const USER = { sub: 'guid-1', name: 'Jane Doe', email: 'jane@corp.local', groups: [] };
	const LDAP = {
		LDAP_URL: 'ldaps://dc.corp.local:636',
		LDAP_BIND_DN: 'CN=svc',
		LDAP_BIND_PASSWORD: 'pw',
		LDAP_SEARCH_BASE: 'DC=corp',
		// docker secret files end in a newline: login trims it, so the hook has to as well
		SESSION_SECRET: 'a-very-long-session-secret-0123456789\n'
	};
	const cookie = () =>
		signSession(makeSessionPayload(USER, 3600), resolveLdapConfig(LDAP)!.sessionSecret);

	it('accepts the token login signs', async () => {
		Object.assign(env, LDAP);
		expect((await run('https://ats.example/', { cookie: await cookie() })).user).toEqual(USER);
	});

	it('is ignored outside ldap mode', async () => {
		Object.assign(env, { SESSION_SECRET: LDAP.SESSION_SECRET });
		expect((await run('https://ats.example/', { cookie: await cookie() })).user).toBeNull();
	});
});
