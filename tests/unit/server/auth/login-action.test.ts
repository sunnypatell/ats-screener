import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

// a directory with one user, "right" as the password, and a switch per phase that cuts the line
const directory = vi.hoisted(() => ({
	down: '' as '' | 'service' | 'search' | 'user',
	refusal: '',
	guesses: 0
}));
vi.mock('ldapts', () => ({
	Client: class {
		async bind(dn: string, password: string) {
			await new Promise((r) => setTimeout(r, 5));
			const phase = dn === 'CN=svc' ? 'service' : 'user';
			if (phase === 'user') directory.guesses++;
			if (directory.down === phase) throw new Error('connect ECONNREFUSED 10.0.0.1:636');
			if (phase === 'user' && password !== 'right') {
				throw Object.assign(new Error(directory.refusal), { code: 49 });
			}
		}
		async search() {
			if (directory.down === 'search') throw new Error('Connection closed');
			return { searchEntries: [{ dn: 'CN=jdoe', userPrincipalName: 'jdoe@corp.local' }] };
		}
		async unbind() {}
	}
}));

import { actions } from '../../../../src/routes/login/+page.server';

let n = 0;
const freshIp = () => `10.2.0.${++n}`;

async function signIn(ip: string | undefined, password = 'wrong', headers = {}) {
	const url = new URL('https://ats.example/login');
	const request = new Request(url, {
		method: 'POST',
		headers,
		body: new URLSearchParams({ username: 'jdoe', password })
	});
	const event = { request, url, cookies: { set: vi.fn() }, getClientAddress: () => ip };
	try {
		const res = await actions.default(event as never);
		return res as unknown as { status: number; data: { message: string } };
	} catch (err) {
		// kit's redirect() throws, which is how a successful sign-in ends
		return err as { status: number; data?: undefined };
	}
}
const statuses = async (attempts: Promise<{ status: number }>[]) =>
	(await Promise.all(attempts)).map((r) => r.status);

beforeEach(() => {
	directory.down = '';
	directory.refusal = '80090308: data 52e, v1db1';
	directory.guesses = 0;
	Object.assign(env, {
		LDAP_URL: 'ldaps://dc.corp.local:636',
		LDAP_BIND_DN: 'CN=svc',
		LDAP_BIND_PASSWORD: 'pw',
		LDAP_SEARCH_BASE: 'DC=corp',
		SESSION_SECRET: 'a-very-long-session-secret-0123456789'
	});
});

describe('ldap sign-in lockout', () => {
	it('lets only five parallel guesses reach the directory', async () => {
		const ip = freshIp();
		const got = await statuses(Array.from({ length: 30 }, () => signIn(ip)));
		expect(got.filter((s) => s === 401)).toHaveLength(5);
		expect(got.filter((s) => s === 429)).toHaveLength(25);
		expect(directory.guesses).toBe(5);
	});

	it('asks for a short wait when correct sign-ins arrive together', async () => {
		const ip = freshIp();
		const got = await Promise.all(Array.from({ length: 12 }, () => signIn(ip, 'right')));
		expect(got.filter((r) => r.status === 303)).toHaveLength(5);
		const refused = got.filter((r) => r.status === 429);
		expect(refused).toHaveLength(7);
		expect(refused[0].data?.message).toBe('Too many attempts. Try again in 10s.');
		expect((await signIn(ip, 'right')).status).toBe(303);
	});

	it.each(['service', 'search', 'user'] as const)(
		'never locks anyone out while the directory is down (%s)',
		async (phase) => {
			const ip = freshIp();
			directory.down = phase;
			for (let i = 0; i < 8; i++) expect((await signIn(ip)).status).toBe(401);
			directory.down = '';
			expect((await signIn(ip, 'right')).status).toBe(303);
		}
	);

	it('counts a refusal whose text reads like a connection error', async () => {
		const ip = freshIp();
		directory.refusal = 'Cannot authenticate user uid=jdoe,ou=Connecticut';
		for (let i = 0; i < 5; i++) expect((await signIn(ip)).status).toBe(401);
		expect((await signIn(ip)).status).toBe(429);
	});

	it('keeps counting real failures across an outage', async () => {
		const ip = freshIp();
		for (let i = 0; i < 4; i++) await signIn(ip);
		directory.down = 'service';
		for (let i = 0; i < 3; i++) await signIn(ip);
		directory.down = '';
		expect((await signIn(ip)).data?.message).toMatch(/incorrect username or password/i);
		expect((await signIn(ip, 'right')).status).toBe(429);
	});

	it('counts a public ipv6 network once and ignores a forged address header', async () => {
		for (let i = 1; i <= 5; i++) {
			const forged = { 'x-forwarded-for': freshIp() };
			expect((await signIn(`2001:db8:5:6::${i}`, 'wrong', forged)).status).toBe(401);
		}
		expect((await signIn('2001:db8:5:6::9', 'right')).status).toBe(429);
	});

	it('still signs people in when the server reports no address', async () => {
		expect((await signIn(undefined, 'right')).status).toBe(303);
	});

	it('starts over after a successful sign-in', async () => {
		const ip = freshIp();
		for (let i = 0; i < 4; i++) await signIn(ip);
		expect((await signIn(ip, 'right')).status).toBe(303);
		for (let i = 0; i < 4; i++) expect((await signIn(ip)).status).toBe(401);
	});
});
