import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { handle } from '../../../src/hooks.server';
import { resolveLdapConfig } from '../../../src/lib/server/auth/config';
import { makeSessionPayload, signSession } from '../../../src/lib/server/auth/session';

async function run(url: string, init: { response?: Response; cookie?: string } = {}) {
	const event = {
		url: new URL(url),
		locals: {} as { user?: unknown },
		cookies: { get: () => init.cookie }
	};
	const response = await handle({
		event,
		resolve: async () => init.response ?? new Response('ok')
	} as never);
	return { headers: response.headers, user: event.locals.user };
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
			'permissions-policy': expect.stringMatching(/interest-cohort=\(\).*browsing-topics=\(\)/),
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
