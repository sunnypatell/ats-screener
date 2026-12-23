import { afterEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env }));

import { load } from '../../../src/routes/+layout.server';

const LDAP = {
	LDAP_URL: 'ldaps://dc.corp.local',
	LDAP_BIND_DN: 'CN=svc',
	LDAP_BIND_PASSWORD: 'secret',
	LDAP_SEARCH_BASE: 'DC=corp',
	SESSION_SECRET: 'a-very-long-session-secret-0123456789'
};

// kit reruns a load on navigation only when it read the path
async function readsPath(vars: Record<string, string>) {
	Object.assign(env, vars);
	const pathname = vi.fn(() => '/scanner');
	const url = Object.defineProperty({}, 'pathname', { get: pathname });
	const data = await load({ locals: { user: null }, url } as never);
	return { mode: (data as { authMode: string }).authMode, read: pathname.mock.calls.length > 0 };
}

afterEach(() => {
	for (const key of Object.keys(env)) delete env[key];
});

describe('root layout load', () => {
	it('asks again on every navigation in ldap mode only', async () => {
		expect(await readsPath(LDAP)).toEqual({ mode: 'ldap', read: true });
	});

	it('costs no request per navigation on the hosted app', async () => {
		expect(
			await readsPath({ PUBLIC_FIREBASE_API_KEY: 'k', PUBLIC_FIREBASE_PROJECT_ID: 'p' })
		).toEqual({ mode: 'firebase', read: false });
	});
});
