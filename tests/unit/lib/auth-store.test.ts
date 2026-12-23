import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));
const pub = vi.hoisted(() => ({ PUBLIC_FIREBASE_PROJECT_ID: '' }));
vi.mock('$env/dynamic/public', () => ({ env: pub }));

const net = vi.hoisted(() => ({ down: false }));
const sdk = vi.hoisted(() => ({
	notify: (_user: object | null) => {},
	createAccount: vi.fn(async () => ({ user: {} })),
	popup: vi.fn(async () => ({}))
}));
vi.mock('firebase/app', () => ({
	getApps: () => [],
	initializeApp: () => {
		if (net.down) throw new TypeError('Failed to fetch dynamically imported module');
		return {};
	}
}));
vi.mock('firebase/auth', () => ({
	getAuth: () => ({}),
	getRedirectResult: async () => null,
	getAdditionalUserInfo: () => null,
	onAuthStateChanged: (_auth: unknown, cb: typeof sdk.notify) => void (sdk.notify = cb),
	signInWithEmailAndPassword: async (_auth: unknown, email: string) => sdk.notify({ email }),
	createUserWithEmailAndPassword: sdk.createAccount,
	signInWithPopup: sdk.popup,
	GoogleAuthProvider: class {}
}));
vi.mock('firebase/firestore', () => ({
	getFirestore: () => {
		throw new TypeError('Failed to fetch dynamically imported module');
	}
}));

const load = async () => (await import('../../../src/lib/stores/auth.svelte')).authStore;

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('firebase sign-in after a failed sdk load', () => {
	it('reports the failure, then works again once the network is back', async () => {
		pub.PUBLIC_FIREBASE_PROJECT_ID = 'p';
		net.down = true;
		const store = await load();
		await expect(store.signInWithEmail('a@b.co', 'password')).rejects.toThrow(/Failed to fetch/);
		expect(store.error).toMatch(/Please try again/);

		net.down = false;
		await store.signInWithEmail('a@b.co', 'password');
		expect(store.error).toBeNull();
		expect(store.isAuthenticated).toBe(true);
		expect(store.email).toBe('a@b.co');
	});
});

// the counter write needs firestore, so an account made without it would never be counted
it('creates no account while firestore cannot load', async () => {
	pub.PUBLIC_FIREBASE_PROJECT_ID = 'p';
	const store = await load();
	await expect(store.signUpWithEmail('a@b.co', 'password', 'A')).rejects.toThrow(/Failed to fetch/);
	await expect(store.signInWithGoogle()).rejects.toThrow(/Failed to fetch/);
	expect(sdk.createAccount).not.toHaveBeenCalled();
	expect(sdk.popup).not.toHaveBeenCalled();
});

describe('ldap sign-out', () => {
	const signedIn = async () => {
		pub.PUBLIC_FIREBASE_PROJECT_ID = '';
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(null, { status: 204 }))
		);
		const store = await load();
		store.hydrateFromServer({
			authMode: 'ldap',
			user: { sub: 's', name: 'Jane', email: 'jane@corp.example', groups: [] }
		});
		return store;
	};

	// the service worker caches pages with the user's name and email in them
	it('has cleared every cache by the time it resolves', async () => {
		const names = new Set(['cache-1', 'cache-2']);
		vi.stubGlobal('caches', {
			keys: async () => [...names],
			delete: async (name: string) => {
				await new Promise((r) => setTimeout(r));
				return names.delete(name);
			}
		});
		const store = await signedIn();
		await store.signOut();
		expect([...names]).toEqual([]);
		expect(store.isAuthenticated).toBe(false);
	});

	it('still signs out where CacheStorage is missing or failing', async () => {
		const store = await signedIn();
		expect('caches' in globalThis).toBe(false);
		await store.signOut();
		expect(store.isAuthenticated).toBe(false);

		const again = await signedIn();
		vi.stubGlobal('caches', { keys: () => Promise.reject(new Error('denied')) });
		await again.signOut();
		expect(again.isAuthenticated).toBe(false);
	});
});
