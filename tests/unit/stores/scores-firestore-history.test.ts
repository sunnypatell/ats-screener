// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// hosted history: whose list is shown, and which scans a save deletes
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$lib/log', () => ({
	logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FIREBASE_PROJECT_ID: 'p' } }));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApps: () => [] }));
vi.mock('firebase/auth', () => ({
	getAuth: () => ({}),
	onAuthStateChanged: () => {},
	getRedirectResult: async () => null,
	getAdditionalUserInfo: () => null
}));

type Scan = { timestamp: string; fileName: string };
type Clause = { startAfter?: string; limit?: number };
const fs = vi.hoisted(() => ({
	scans: {} as Record<string, Record<string, Scan>>,
	reads: 0,
	// lets a test hold a query open or make it fail
	beforeRead: async (_path: string) => {},
	// the sdk shows a write to queries before the server confirms it
	confirmWrite: async () => {}
}));
vi.mock('firebase/firestore', () => ({
	getFirestore: () => ({}),
	collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
	doc: () => '',
	setDoc: async () => {},
	serverTimestamp: () => 0,
	orderBy: () => ({}),
	limit: (n: number) => ({ limit: n }),
	startAfter: (t: string) => ({ startAfter: t }),
	query: (ref: { path: string }, ...clauses: Clause[]) => Object.assign({}, ref, ...clauses),
	addDoc: async ({ path }: { path: string }, data: Scan) => {
		(fs.scans[path] ??= {})[data.fileName] = data;
		await fs.confirmWrite();
		return { id: data.fileName };
	},
	deleteDoc: async (ref: { path: string; id: string }) => void delete fs.scans[ref.path][ref.id],
	getDocs: async ({ path, startAfter, limit }: { path: string } & Clause) => {
		await fs.beforeRead(path);
		const docs = Object.entries(fs.scans[path] ?? {})
			.sort(([, a], [, b]) => b.timestamp.localeCompare(a.timestamp))
			.filter(([, s]) => !startAfter || s.timestamp < startAfter)
			.slice(0, limit)
			.map(([id, data]) => ({ id, data: () => data, ref: { path, id } }));
		fs.reads += docs.length;
		return { docs, size: docs.length };
	}
}));

const RESULTS = [{ system: 'Workday', overallScore: 70, passesFilter: true }] as never;
const names = (entries: { fileName?: string }[]) => entries.map((e) => e.fileName);
const stored = () => Object.keys(fs.scans['users/ann/scans'] ?? {}).sort();

function seed(uid: string, count: number) {
	fs.scans[`users/${uid}/scans`] = Object.fromEntries(
		Array.from({ length: count }, (_, i) => [
			`${uid}${i}`,
			{ timestamp: `2026-01-0${i + 1}`, fileName: `${uid}${i}` }
		])
	);
}

async function signedIn(uid: string) {
	vi.resetModules();
	const { authStore } = await import('../../../src/lib/stores/auth.svelte');
	const { scoresStore } = await import('../../../src/lib/stores/scores.svelte');
	authStore.user = { uid } as never;
	return { authStore, scoresStore };
}

describe('hosted scan history', () => {
	beforeEach(() => {
		fs.scans = {};
		fs.reads = 0;
		fs.beforeRead = async () => {};
		fs.confirmWrite = async () => {};
	});

	it('drops a load that lands after another user signed in', async () => {
		seed('ann', 2);
		seed('bea', 1);
		const { authStore, scoresStore } = await signedIn('ann');
		let release = () => {};
		const held = vi.fn(() => new Promise<void>((r) => (release = r)));
		fs.beforeRead = (path) => (path.includes('ann') ? held() : Promise.resolve());
		const late = scoresStore.loadHistory();
		await vi.waitFor(() => expect(held).toHaveBeenCalled());
		authStore.user = { uid: 'bea' } as never;
		await scoresStore.loadHistory();
		release();
		await late;
		expect(names(scoresStore.history)).toEqual(['bea0']);
	});

	it('leaves a save that lands late out of the next user list', async () => {
		const { authStore, scoresStore } = await signedIn('ann');
		scoresStore.finishScoring(RESULTS, 'new');
		authStore.user = { uid: 'bea' } as never;
		await vi.waitFor(() => expect(stored()).toEqual(['new']));
		await new Promise((r) => setTimeout(r, 20));
		expect(scoresStore.history).toEqual([]);
	});

	it('deletes only the scans older than the five listed', async () => {
		seed('ann', 6);
		const { scoresStore } = await signedIn('ann');
		await scoresStore.loadHistory();
		fs.reads = 0;
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(stored()).toEqual(['ann2', 'ann3', 'ann4', 'ann5', 'new']));
		expect(names(scoresStore.history)).toEqual(['new', 'ann5', 'ann4', 'ann3', 'ann2']);
		expect(fs.reads).toBe(2);
	});

	it('lists a scan once when a load saw it before the save finished', async () => {
		seed('ann', 5);
		const { scoresStore } = await signedIn('ann');
		fs.confirmWrite = () => scoresStore.loadHistory();
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(stored()).not.toContain('ann0'));
		await new Promise((r) => setTimeout(r, 20));
		expect(names(scoresStore.history)).toEqual(['new', 'ann4', 'ann3', 'ann2', 'ann1']);
		expect(stored()).toEqual(['ann1', 'ann2', 'ann3', 'ann4', 'new']);
	});

	it('clears only the history of the user who asked', async () => {
		seed('ann', 1);
		seed('bea', 1);
		const { authStore, scoresStore } = await signedIn('ann');
		fs.beforeRead = async (path) => {
			if (!path.includes('ann')) return;
			authStore.user = { uid: 'bea' } as never;
			await scoresStore.loadHistory();
		};
		await scoresStore.clearHistory();
		expect(names(scoresStore.history)).toEqual(['bea0']);
		expect(Object.keys(fs.scans['users/bea/scans'])).toEqual(['bea0']);
	});

	it('deletes nothing while the list has not loaded', async () => {
		seed('ann', 5);
		const { scoresStore } = await signedIn('ann');
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['new']));
		await new Promise((r) => setTimeout(r, 20));
		expect(stored()).toHaveLength(6);
	});

	it('still lists the new scan when the cleanup fails', async () => {
		seed('ann', 5);
		const { scoresStore } = await signedIn('ann');
		await scoresStore.loadHistory();
		fs.beforeRead = () => Promise.reject(new Error('offline'));
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(names(scoresStore.history)[0]).toBe('new'));
	});

	it('keeps ldap history on the device when firebase is configured too', async () => {
		const { authStore, scoresStore } = await signedIn('ann');
		authStore.hydrateFromServer({
			authMode: 'ldap',
			user: { sub: 'guid', name: 'Ada', email: '', groups: [] }
		});
		scoresStore.finishScoring(RESULTS, 'ada');
		await scoresStore.loadHistory();
		expect(names(scoresStore.history)).toEqual(['ada']);
		await scoresStore.clearHistory();
		expect(scoresStore.history).toEqual([]);
		expect(localStorage.length).toBe(0);
		expect(fs.scans).toEqual({});
	});
});
