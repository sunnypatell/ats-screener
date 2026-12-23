import { beforeEach, describe, expect, it, vi } from 'vitest';

// stats/public.userCount is read by the landing page and by a separate site over the firestore
// rest api, so the database, path, field and once-per-new-account rule are a public contract
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FIREBASE_PROJECT_ID: 'p' } }));

const fs = vi.hoisted(() => ({
	getFirestore: vi.fn((_app: unknown, database: string) => ({ database })),
	doc: vi.fn((db: { database: string }, ...path: string[]) => [db.database, ...path].join('/')),
	increment: vi.fn((n: number) => ({ increment: n })),
	updateDoc: vi.fn(async (_ref: string, _data: object) => {})
}));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApps: () => [] }));
vi.mock('firebase/firestore', () => fs);
const account = vi.hoisted(() => ({ isNew: true }));
vi.mock('firebase/auth', () => ({
	getAuth: () => ({}),
	GoogleAuthProvider: class {},
	signInWithPopup: async () => ({}),
	signInWithRedirect: async () => {},
	getAdditionalUserInfo: () => ({ isNewUser: account.isNew }),
	signInWithEmailAndPassword: async () => ({}),
	createUserWithEmailAndPassword: async () => ({ user: {} }),
	updateProfile: async () => {},
	sendEmailVerification: async () => {}
}));

import { authStore } from '../../../src/lib/stores/auth.svelte';

const BUMP = [['default/stats/public', { userCount: { increment: 1 } }]];
const settle = () => new Promise((r) => setTimeout(r));

describe('public user counter', () => {
	beforeEach(() => void (account.isNew = true));

	it('goes up by one for a new google account', async () => {
		await authStore.signInWithGoogle();
		await settle();
		expect(fs.updateDoc.mock.calls).toEqual(BUMP);
	});

	it('goes up by one for a new email account', async () => {
		await authStore.signUpWithEmail('a@b.co', 'password', 'A');
		await settle();
		expect(fs.updateDoc.mock.calls).toEqual(BUMP);
	});

	it('does not move when an existing account signs in', async () => {
		account.isNew = false;
		await authStore.signInWithGoogle();
		await authStore.signInWithEmail('a@b.co', 'password');
		await settle();
		expect(fs.updateDoc).not.toHaveBeenCalled();
	});
});
