import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// stats/public.userCount is read by the landing page and by a separate site over the firestore
// rest api, so the database, path and field are a public contract. firestore.rules only accept
// the bump in one request with the account's marker
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FIREBASE_PROJECT_ID: 'p' } }));

const batch = vi.hoisted(() => ({ set: vi.fn(), update: vi.fn(), commit: vi.fn(async () => {}) }));
const fs = vi.hoisted(() => ({
	getFirestore: vi.fn((_app: unknown, database: string) => ({ database })),
	doc: vi.fn((db: { database: string }, ...path: string[]) => [db.database, ...path].join('/')),
	increment: vi.fn((n: number) => ({ increment: n })),
	serverTimestamp: () => 'now',
	writeBatch: () => batch
}));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApps: () => [] }));
vi.mock('firebase/firestore', () => fs);
const account = vi.hoisted(() => ({
	isNew: true,
	user: { uid: 'firebase-uid', email: 'Jane.Doe@gmail.com' }
}));
vi.mock('firebase/auth', () => ({
	getAuth: () => ({}),
	GoogleAuthProvider: class {},
	signInWithPopup: async () => ({ user: account.user }),
	signInWithRedirect: async () => {},
	getAdditionalUserInfo: () => ({ isNewUser: account.isNew }),
	signInWithEmailAndPassword: async () => ({}),
	createUserWithEmailAndPassword: async () => ({
		user: { uid: 'firebase-uid', email: 'a@gmail.com' }
	}),
	updateProfile: async () => {},
	sendEmailVerification: async () => {}
}));

import { authStore } from '../../../src/lib/stores/auth.svelte';

const settle = () => new Promise((r) => setTimeout(r, 10));

describe('public user counter', () => {
	beforeEach(() => {
		account.isNew = true;
		account.user = { uid: 'firebase-uid', email: 'Jane.Doe@gmail.com' };
	});

	it('goes up by one for a new gmail user, marked by a hash of the mailbox', async () => {
		await authStore.signInWithGoogle();
		await settle();
		const hash = createHash('sha256').update('janedoe@gmailcom').digest('hex');
		expect(batch.set.mock.calls).toEqual([[`default/counted/${hash}`, { at: 'now' }]]);
		expect(batch.update.mock.calls).toEqual([
			['default/stats/public', { userCount: { increment: 1 } }]
		]);
		expect(batch.commit).toHaveBeenCalledOnce();
	});

	it('does not move for an email account, which a script can create', async () => {
		await authStore.signUpWithEmail('a@b.co', 'password', 'A');
		await settle();
		expect(batch.commit).not.toHaveBeenCalled();
	});

	it('does not move for a google account on another domain', async () => {
		account.user = { uid: 'firebase-uid', email: 'jane@notgmail.com' };
		await authStore.signInWithGoogle();
		await settle();
		expect(batch.commit).not.toHaveBeenCalled();
	});

	it('leaves the sign-in alone when the rules refuse the bump', async () => {
		batch.commit.mockRejectedValueOnce(new Error('permission-denied'));
		await authStore.signInWithGoogle();
		await settle();
		expect(authStore.error).toBeNull();
	});

	it('does not move when an existing account signs in', async () => {
		account.isNew = false;
		await authStore.signInWithGoogle();
		await authStore.signInWithEmail('a@b.co', 'password');
		await settle();
		expect(batch.commit).not.toHaveBeenCalled();
	});
});
