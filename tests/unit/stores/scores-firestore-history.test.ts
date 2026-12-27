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

type Scan = { timestamp: string; fileName: string; results?: unknown };
type Usage = { total: number; count: number; since?: string; log?: string };
type Clause = { startAfter?: string; limit?: number };
const fs = vi.hoisted(() => ({
	scans: {} as Record<string, Record<string, Scan>>,
	usage: {} as Record<string, Usage>,
	logs: {} as Record<string, object>,
	// errors the next saves fail with, in order
	refusals: [] as Error[],
	reads: 0,
	// lets a test hold a query open or make it fail
	beforeRead: async (_path: string) => {},
	beforeAnswer: async () => {},
	// the sdk shows a write to queries before the server confirms it
	confirmWrite: async () => {}
}));
const failure = vi.hoisted(() => (code: string) => Object.assign(new Error(code), { code }));
vi.mock('firebase/firestore', () => ({
	getFirestore: () => ({}),
	collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
	doc: (_db: unknown, ...path: string[]) => path.join('/'),
	serverTimestamp: () => 'now',
	runTransaction: async (_db: unknown, save: (tx: object) => Promise<string>) => {
		const writes: [string, object][] = [];
		const slot = await save({
			get: async (path: string) => ({ data: () => fs.usage[path] }),
			set: (path: string, data: object) => void writes.push([path, data])
		});
		if (fs.refusals.length) throw fs.refusals.shift();
		for (const [path, data] of writes) {
			const [, user, folder, id] = path.split('/');
			if (folder === 'scans') (fs.scans[`users/${user}/scans`] ??= {})[id] = data as Scan;
			else if (folder === 'usage') fs.usage[path] = { ...fs.usage[path], ...(data as Usage) };
			else fs.logs[path.split('/')[1]] = data;
		}
		await fs.confirmWrite();
		return slot;
	},
	orderBy: () => ({}),
	limit: (n: number) => ({ limit: n }),
	startAfter: (t: string) => ({ startAfter: t }),
	query: (ref: { path: string }, ...clauses: Clause[]) => Object.assign({}, ref, ...clauses),
	deleteDoc: async ({ path, id }: { path: string; id: string }) => {
		if (!fs.scans[path][id]) throw failure('permission-denied');
		delete fs.scans[path][id];
	},
	getDocs: async ({ path, startAfter, limit }: { path: string } & Clause) => {
		await fs.beforeRead(path);
		const docs = Object.entries(fs.scans[path] ?? {})
			.sort(([, a], [, b]) => b.timestamp.localeCompare(a.timestamp))
			.filter(([, s]) => !startAfter || s.timestamp < startAfter)
			.slice(0, limit)
			.map(([id, data]) => ({ id, data: () => data, ref: { path, id } }));
		fs.reads += docs.length;
		await fs.beforeAnswer();
		return { docs, size: docs.length };
	}
}));

const RESULTS = [{ system: 'Workday', overallScore: 70, passesFilter: true }] as never;
const names = (entries: { fileName?: string }[]) => entries.map((e) => e.fileName);
const stored = () =>
	Object.values(fs.scans['users/ann/scans'] ?? {})
		.map((s) => s.fileName)
		.sort();
const denied = () => failure('permission-denied');
const usage = () => fs.usage['users/ann/usage/scans'];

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
	authStore.user = { uid, email: `${uid}@b.co` } as never;
	return { authStore, scoresStore };
}

describe('hosted scan history', () => {
	beforeEach(() => {
		fs.scans = {};
		fs.usage = {};
		fs.logs = {};
		fs.refusals = [];
		fs.reads = 0;
		fs.beforeRead = async () => {};
		fs.beforeAnswer = async () => {};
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

	it('reuses five slots and still lists every save as its own entry', async () => {
		const { scoresStore } = await signedIn('ann');
		const ids = new Set<string>();
		for (let i = 1; i <= 7; i++) {
			scoresStore.finishScoring(RESULTS, `scan${i}`);
			await vi.waitFor(() => expect(names(scoresStore.history)[0]).toBe(`scan${i}`));
			ids.add(scoresStore.history[0].id);
			await new Promise((r) => setTimeout(r, 2));
		}
		expect(names(scoresStore.history)).toEqual(['scan7', 'scan6', 'scan5', 'scan4', 'scan3']);
		expect(ids.size).toBe(7);
		expect(Object.keys(fs.scans['users/ann/scans']).sort()).toEqual(['0', '1', '2', '3', '4']);
		expect(usage()).toMatchObject({ total: 7, count: 7 });
		// the rules only take a scan as a string, and a log entry the save names
		expect(typeof fs.scans['users/ann/scans'][0].results).toBe('string');
		expect(Object.keys(fs.logs)).toHaveLength(7);
		expect(fs.logs[usage().log!]).toMatchObject({ uid: 'ann', email: 'ann@b.co' });
		const saved = scoresStore.history.map((e) => e.id);
		await scoresStore.loadHistory();
		expect(scoresStore.history.map((e) => e.id)).toEqual(saved);
		expect(scoresStore.history[0].results).toEqual(RESULTS);
	});

	it('trims only the keyword lists of a scan the rules would refuse as too large', async () => {
		const missing = Array.from({ length: 4000 }, (_, i) => `keyword-number-${i}-長い`);
		const huge = [{ ...(RESULTS[0] as object), breakdown: { keywordMatch: { missing } } }] as never;
		const { scoresStore } = await signedIn('ann');
		scoresStore.finishScoring(huge, 'huge');
		await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['huge']));
		const [saved] = scoresStore.history[0].results;
		expect(saved.overallScore).toBe(70);
		expect(saved.breakdown.keywordMatch.missing).toEqual(missing.slice(0, 200));
	});

	it('starts a new day of saves once the last one is spent', async () => {
		fs.usage['users/ann/usage/scans'] = { total: 250, count: 100, since: 'yesterday' };
		const { scoresStore } = await signedIn('ann');
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(usage()).toMatchObject({ total: 251, count: 1, since: 'now' }));
	});

	it('saves again after losing a race to another tab, and gives up at the daily cap', async () => {
		const { scoresStore } = await signedIn('ann');
		fs.refusals = [denied()];
		scoresStore.finishScoring(RESULTS, 'raced');
		await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['raced']));
		fs.refusals = Array.from({ length: 4 }, denied);
		scoresStore.finishScoring(RESULTS, 'over');
		await vi.waitFor(() => expect(fs.refusals).toEqual([]));
		await new Promise((r) => setTimeout(r, 20));
		expect(names(scoresStore.history)).toEqual(['raced']);
		expect(scoresStore.hasResults).toBe(true);
	});

	it('saves scans finished offline once the network is back, in order', async () => {
		const { scoresStore } = await signedIn('ann');
		fs.refusals = [failure('unavailable')];
		scoresStore.finishScoring(RESULTS, 'first');
		scoresStore.finishScoring(RESULTS, 'second');
		await vi.waitFor(() => expect(fs.refusals).toEqual([]));
		await new Promise((r) => setTimeout(r, 20));
		expect(scoresStore.history).toEqual([]);
		window.dispatchEvent(new Event('online'));
		await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['second', 'first']));
		expect(usage()).toMatchObject({ total: 2, count: 2 });
	});

	it('saves a scan once when only the answer got lost', async () => {
		const { scoresStore } = await signedIn('ann');
		const lost = vi.fn(async () => {
			fs.confirmWrite = async () => {};
			throw failure('unavailable');
		});
		fs.confirmWrite = lost;
		scoresStore.finishScoring(RESULTS, 'new');
		await vi.waitFor(() => expect(lost).toHaveBeenCalled());
		await new Promise((r) => setTimeout(r, 20));
		window.dispatchEvent(new Event('online'));
		await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['new']));
		expect(stored()).toEqual(['new']);
		expect(usage()).toMatchObject({ total: 1, count: 1 });
	});

	it('lists a scan saved while the history was loading', async () => {
		const { scoresStore } = await signedIn('ann');
		fs.beforeAnswer = async () => {
			fs.beforeAnswer = async () => {};
			scoresStore.finishScoring(RESULTS, 'new');
			await vi.waitFor(() => expect(names(scoresStore.history)).toEqual(['new']));
		};
		await scoresStore.loadHistory();
		expect(names(scoresStore.history)).toEqual(['new']);
		expect(scoresStore.historyLoading).toBe(false);
	});

	it('clears the history in two tabs at once', async () => {
		seed('ann', 5);
		const tabs = [(await signedIn('ann')).scoresStore, (await signedIn('ann')).scoresStore];
		await Promise.all(tabs.map((t) => t.loadHistory()));
		await Promise.all(tabs.map((t) => t.clearHistory()));
		expect(tabs.map((t) => t.history.length)).toEqual([0, 0]);
		expect(stored()).toEqual([]);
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
