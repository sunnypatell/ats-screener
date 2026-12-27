import { browser } from '$app/environment';
import type { User } from 'firebase/auth';
import type { DocumentReference } from 'firebase/firestore';
import { env as publicEnv } from '$env/dynamic/public';
import type { ScoreResult } from '$engine/scorer/types';
import { firebaseConfigured, getFirebase } from '$lib/firebase';
import { logger } from '$lib/log';
import { parseSampleRate, shouldSample } from '$lib/sampling';
import { authStore } from './auth.svelte';

const MAX_HISTORY = 5;
// both mirror firestore.rules: saves per account before its day has to be over, and scan size
const MAX_DAILY_SAVES = 100;
const MAX_RESULT_BYTES = 100_000;

// self-host history bucket. when firebase is not configured we persist scan
// history to localStorage under this key (capped at MAX_HISTORY entries,
// newest-first, same shape as the firestore documents) so installs without
// firebase get session-spanning history on the same device. data size is
// well under quota (5 entries x ~10kb = 50kb), localStorage is the right
// fit per `jd-library.svelte.ts` precedent and best-practice guidance.
const LOCAL_HISTORY_KEY = 'ats_local_scan_history_v1';

// ldap users have no firestore account, even when firebase is configured too
function usesLocalHistory(): boolean {
	return !firebaseConfigured || authStore.mode === 'ldap';
}

// in ldap self-host mode the local bucket is namespaced by the signed-in AD
// user's stable subject (objectGUID) so two users sharing a browser don't see
// each other's history. anonymous 'none' mode keeps the bare legacy key, so the
// existing self-host behaviour (and any stored data) is untouched.
function localHistoryKey(): string {
	if (authStore.mode === 'ldap' && authStore.ldapSub) {
		return `${LOCAL_HISTORY_KEY}__${authStore.ldapSub}`;
	}
	return LOCAL_HISTORY_KEY;
}

function readLocalHistory(): ScanHistoryEntry[] {
	if (!browser) return [];
	try {
		const raw = localStorage.getItem(localHistoryKey());
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch (err) {
		logger.warn('history.local_read_failed', {
			error: err instanceof Error ? err.message : String(err)
		});
		return [];
	}
}

function writeLocalHistory(entries: ScanHistoryEntry[]): void {
	if (!browser) return;
	try {
		localStorage.setItem(localHistoryKey(), JSON.stringify(entries));
	} catch (err) {
		// quota exceeded or storage disabled (incognito, sandboxed iframes).
		// in-memory history still works for the current session, we just
		// lose persistence. swallow so the scan flow does not break.
		logger.warn('history.local_write_failed', {
			error: err instanceof Error ? err.message : String(err)
		});
	}
}

function clearLocalHistory(): void {
	if (!browser) return;
	try {
		localStorage.removeItem(localHistoryKey());
	} catch {
		// removeItem rarely throws but defend against pathological storage.
	}
}
// admin scan_logs are observability, not user data. at 50k users they alone
// would push past firestore spark's 20k writes/day cap, so we accept losing
// detail in exchange for staying free. default 1.0 (no behavior change at
// current scale); set PUBLIC_SCAN_LOG_SAMPLE_RATE to e.g. 0.1 to keep 10% of
// scans logged once traffic ramps.
const SCAN_LOG_SAMPLE_RATE = parseSampleRate(publicEnv.PUBLIC_SCAN_LOG_SAMPLE_RATE);

// inverted timestamp so newest logs sort first in Firebase Console. the random part keeps two
// tabs that save in the same millisecond apart
function scanLogId(uid: string): string {
	const now = new Date();
	const inverted = (9999999999999 - now.getTime()).toString().padStart(13, '0');
	const random = Math.random().toString(36).slice(2, 8);
	return `0_${inverted}_${now.toISOString().slice(0, 10)}_${uid.slice(0, 6)}_${random}`;
}

function networkBack(): Promise<unknown> {
	return Promise.race([
		new Promise((resolve) => addEventListener('online', resolve, { once: true })),
		new Promise((resolve) => setTimeout(resolve, 30_000))
	]);
}

const errorCode = (err: unknown) => (err as { code?: string } | null)?.code ?? '';

async function deleteScan(ref: DocumentReference): Promise<void> {
	const { deleteDoc } = await import('firebase/firestore');
	try {
		await deleteDoc(ref);
	} catch (err) {
		// the rules refuse to delete a scan that another tab already deleted
		if (errorCode(err) !== 'permission-denied') throw err;
	}
}

export interface ScanHistoryEntry {
	id: string;
	timestamp: string;
	mode: 'general' | 'targeted';
	averageScore: number;
	passingCount: number;
	results: ScoreResult[];
	fileName?: string;
	jobDescriptionSnippet?: string;
}

type StoredScan = Omit<ScanHistoryEntry, 'id' | 'results'> & {
	// a json string since 0.7.1, so the rules can cap its size
	results: string | ScoreResult[];
};

// only the keyword lists of a very long job description get past the size the rules allow
function toStored(results: ScoreResult[]): string {
	const json = JSON.stringify(results);
	if (new TextEncoder().encode(json).length <= MAX_RESULT_BYTES) return json;
	return JSON.stringify(results, (_key, v) => (Array.isArray(v) ? v.slice(0, 200) : v));
}

function fromStored(slot: string, scan: StoredScan): ScanHistoryEntry {
	return {
		...scan,
		// slots get reused, so the slot alone would pass a new scan off as the one it replaced
		id: `${slot}-${scan.timestamp}`,
		results: typeof scan.results === 'string' ? JSON.parse(scan.results) : scan.results
	};
}

// tracks ATS scores and job description state
class ScoresStore {
	results = $state<ScoreResult[]>([]);
	jobDescription = $state('');
	isScoring = $state(false);
	llmFallback = $state(false);
	// absolute timestamp (ms) when the AI path becomes available again after a 429
	// null when not rate-limited; UI derives a live countdown from this
	llmRetryAtMs = $state<number | null>(null);
	error = $state<string | null>(null);
	scanHistory = $state<ScanHistoryEntry[]>([]);
	historyLoading = $state(false);
	// true when the dashboard is showing a snapshot loaded from history
	// (suppresses the "you went from X to Y" comparison band)
	isFromHistory = $state(false);
	historyFileName = $state<string | null>(null);
	// captured at startScoring time so the comparison band stays correct during
	// the ~1s race between finishScoring (results visible) and saveToHistory's
	// async reload (which would otherwise leave scanHistory[1] pointing at the
	// scan BEFORE the previous one for that brief window)
	previousScanForComparison = $state<ScanHistoryEntry | null>(null);
	// describe the results on screen, not whatever is in the job description box now
	mode = $state<'general' | 'targeted'>('general');
	scannedAt = $state<number | null>(null);
	// the job description the in-flight scan was started with
	private pendingJD: string | null = null;
	// saves run one at a time, so several finished offline don't race each other afterwards
	private saving: Promise<void> = Promise.resolve();
	private savesListed = 0;

	// in-flight scoring controller; aborted when a new scan starts or the user resets
	// not exposed as $state - it's plumbing, not view state
	private abortController: AbortController | null = null;

	get hasResults(): boolean {
		return this.results.length > 0;
	}

	get averageScore(): number {
		if (this.results.length === 0) return 0;
		return Math.round(
			this.results.reduce((sum, r) => sum + r.overallScore, 0) / this.results.length
		);
	}

	get passingCount(): number {
		return this.results.filter((r) => r.passesFilter).length;
	}

	get hasJobDescription(): boolean {
		return this.jobDescription.trim().length > 0;
	}

	get history(): ScanHistoryEntry[] {
		return this.scanHistory;
	}

	setJobDescription(text: string) {
		this.jobDescription = text;
	}

	// returns a signal the caller threads into in-flight requests
	// any prior in-flight scan is aborted before we hand out the new signal
	startScoring(): AbortSignal {
		this.abortController?.abort();
		this.abortController = new AbortController();
		// snapshot the previous scan for the comparison band. preference order:
		// 1. the currently-visible results (a just-finished scan that may not yet
		//    be in scanHistory if its async saveToHistory is still in flight)
		// 2. scanHistory[0] (most recent saved scan)
		// without (1) a rapid re-scan would compare against scanHistory's STALE
		// top entry - i.e. two generations back instead of the immediate previous
		this.previousScanForComparison = this.hasResults
			? {
					id: '',
					timestamp: new Date().toISOString(),
					mode: this.mode,
					averageScore: this.averageScore,
					passingCount: this.passingCount,
					results: this.results
				}
			: (this.scanHistory[0] ?? null);
		this.pendingJD = this.jobDescription;
		this.isScoring = true;
		this.llmFallback = false;
		this.llmRetryAtMs = null;
		this.isFromHistory = false;
		this.error = null;
		return this.abortController.signal;
	}

	finishScoring(results: ScoreResult[], fileName?: string) {
		const jobDescription = this.pendingJD ?? this.jobDescription;
		this.pendingJD = null;
		this.abortController = null;
		this.results = results;
		this.mode = jobDescription.trim() ? 'targeted' : 'general';
		this.scannedAt = Date.now();
		this.isScoring = false;
		this.saveToHistory(results, jobDescription, fileName);
	}

	// load scan history. firestore for the authenticated user on hosted
	// builds; localStorage on self-host (no firebase configured). both
	// return up to MAX_HISTORY entries newest-first.
	async loadHistory(): Promise<void> {
		if (!browser) return;

		// self-host path: read from localStorage and return synchronously.
		if (usesLocalHistory()) {
			this.historyLoading = true;
			this.scanHistory = readLocalHistory().slice(0, MAX_HISTORY);
			this.historyLoading = false;
			return;
		}

		if (!authStore.isAuthenticated || !authStore.user) return;

		const { uid } = authStore.user;
		const { savesListed } = this;
		let entries: ScanHistoryEntry[] = [];
		this.historyLoading = true;
		try {
			const { db } = await getFirebase();
			const { collection, query, orderBy, limit, getDocs } = await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const q = query(scansRef, orderBy('timestamp', 'desc'), limit(MAX_HISTORY));
			const snapshot = await getDocs(q);

			entries = snapshot.docs.map((d) => fromStored(d.id, d.data() as StoredScan));
		} catch (err) {
			logger.warn('history.load_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
		// signed out or switched accounts meanwhile, the list belongs to someone else now
		if (authStore.user?.uid !== uid) return;
		// a scan saved meanwhile may be missing from what was read
		if (this.savesListed !== savesListed) return this.loadHistory();
		this.scanHistory = entries;
		this.historyLoading = false;
	}

	// save scan results. self-host writes to localStorage, hosted writes to
	// firestore. both maintain the same MAX_HISTORY cap and newest-first
	// ordering so consumers see identical shape across the two backends.
	private async saveToHistory(results: ScoreResult[], jobDescription: string, fileName?: string) {
		if (!browser || results.length === 0) return;
		// read before the first await, the store may describe another scan by then
		const mode = this.mode;

		// self-host path: localStorage only, no firestore round trip, no
		// scan_logs telemetry (scan_logs is an admin-visibility feature for
		// the hosted instance, not user-facing).
		if (usesLocalHistory()) {
			const entry: ScanHistoryEntry = {
				id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
				timestamp: new Date().toISOString(),
				mode,
				averageScore: Math.round(results.reduce((s, r) => s + r.overallScore, 0) / results.length),
				passingCount: results.filter((r) => r.passesFilter).length,
				results,
				...(fileName && { fileName }),
				...(jobDescription && { jobDescriptionSnippet: jobDescription.slice(0, 200) })
			};
			const next = [entry, ...readLocalHistory()].slice(0, MAX_HISTORY);
			writeLocalHistory(next);
			this.scanHistory = next;
			logger.info('history.local_saved', { id: entry.id });
			return;
		}

		if (!authStore.isAuthenticated || !authStore.user) {
			logger.info('history.skip_save', { reason: 'unauthenticated' });
			return;
		}

		try {
			const user = authStore.user;
			const scan: StoredScan = {
				timestamp: new Date().toISOString(),
				mode,
				averageScore: Math.round(results.reduce((s, r) => s + r.overallScore, 0) / results.length),
				passingCount: results.filter((r) => r.passesFilter).length,
				results: toStored(results),
				...(fileName && { fileName: fileName.slice(0, 256) }),
				...(jobDescription && { jobDescriptionSnippet: jobDescription.slice(0, 200) })
			};
			const commit = this.saving.then(() => this.commitScan(user, scan));
			this.saving = commit.then(
				() => {},
				() => {}
			);
			const slot = await commit;
			logger.info('history.saved', { slot });

			if (authStore.user?.uid !== user.uid) return;
			const newEntry = fromStored(slot, scan);
			// a load during the write lists it already. twice would crash /history and prune one too many
			const others = this.scanHistory.filter((e) => e.id !== newEntry.id);
			this.scanHistory = [newEntry, ...others].slice(0, MAX_HISTORY);
			this.savesListed++;
			await this.pruneHistory(user.uid);
		} catch (err) {
			logger.error('history.save_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	// writes the scan over the account's oldest slot, with its log entry and one spent save. the
	// rules only accept the three together, so none of them can be written in a loop
	private async commitScan(user: User, scan: StoredScan): Promise<string> {
		const { db } = await getFirebase();
		const { doc, runTransaction, serverTimestamp } = await import('firebase/firestore');
		const usageRef = doc(db, 'users', user.uid, 'usage', 'scans');
		const log = scanLogId(user.uid);
		const logged = shouldSample(`${user.uid}:${scan.timestamp}`, SCAN_LOG_SAMPLE_RATE);
		const commit = () =>
			runTransaction(db, async (tx) => {
				const usage = (await tx.get(usageRef)).data() as
					{ total: number; count: number; log?: string } | undefined;
				// an earlier try did land, only its answer got lost
				if (usage?.log === log) return String(usage.total % MAX_HISTORY);
				const total = (usage?.total ?? 0) + 1;
				const slot = String(total % MAX_HISTORY);
				// the rules refuse the restart until the last one is a day old
				const spent =
					usage && usage.count < MAX_DAILY_SAVES
						? { count: usage.count + 1 }
						: { count: 1, since: serverTimestamp() };
				tx.set(usageRef, { total, log, at: serverTimestamp(), ...spent }, { merge: true });
				tx.set(doc(db, 'users', user.uid, 'scans', slot), scan);
				if (logged) {
					tx.set(doc(db, 'scan_logs', log), {
						uid: user.uid,
						email: user.email,
						displayName: user.displayName?.slice(0, 128) ?? null,
						fileName: scan.fileName ?? null,
						mode: scan.mode,
						averageScore: scan.averageScore,
						passingCount: scan.passingCount,
						createdAt: serverTimestamp()
					});
				}
				return slot;
			});
		for (let denials = 0; ;) {
			try {
				return await commit();
			} catch (err) {
				const code = errorCode(err);
				// losing a race to another tab shows up as a denial, which the sdk doesn't retry
				if (code === 'permission-denied') {
					if (++denials > 3) throw err;
				} else if (!navigator.onLine || ['unavailable', 'deadline-exceeded'].includes(code)) {
					await networkBack();
				} else throw err;
			}
		}
	}

	// deletes the scans older than the last one listed. a list that is not full yet has none
	private async pruneHistory(uid: string) {
		const oldestKept = this.scanHistory[MAX_HISTORY - 1]?.timestamp;
		if (!oldestKept) return;
		try {
			const { db } = await getFirebase();
			const { collection, getDocs, query, orderBy, startAfter } =
				await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const overflow = await getDocs(
				query(scansRef, orderBy('timestamp', 'desc'), startAfter(oldestKept))
			);
			for (const d of overflow.docs) await deleteScan(d.ref);
		} catch (err) {
			logger.warn('history.prune_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	async clearHistory() {
		if (!browser) return;

		// self-host path: clear the localStorage bucket and reset in-memory.
		if (usesLocalHistory()) {
			clearLocalHistory();
			this.scanHistory = [];
			return;
		}

		if (!authStore.isAuthenticated || !authStore.user) return;

		const { uid } = authStore.user;
		try {
			const { db } = await getFirebase();
			const { collection, getDocs } = await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const snapshot = await getDocs(scansRef);
			for (const d of snapshot.docs) {
				await deleteScan(d.ref);
			}
			if (authStore.user?.uid === uid) this.scanHistory = [];
		} catch (err) {
			logger.warn('history.clear_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	// load a past scan's results into the active dashboard view.
	// must abort any in-flight scan first, otherwise its eventual completion
	// (finishScoring) will stomp the historical snapshot the user just clicked.
	loadFromHistory(entry: ScanHistoryEntry) {
		this.abortController?.abort();
		this.abortController = null;
		this.results = entry.results;
		this.mode = entry.mode;
		this.scannedAt = Date.parse(entry.timestamp) || null;
		this.isScoring = false;
		this.llmFallback = false;
		this.llmRetryAtMs = null;
		this.isFromHistory = true;
		this.historyFileName = entry.fileName ?? null;
		this.previousScanForComparison = null;
		this.error = null;
	}

	setFallback(fallback: boolean, retryAtMs: number | null = null) {
		this.llmFallback = fallback;
		this.llmRetryAtMs = retryAtMs;
	}

	setError(message: string) {
		this.abortController?.abort();
		this.abortController = null;
		this.error = message;
		this.isScoring = false;
		this.llmFallback = false;
		this.llmRetryAtMs = null;
	}

	reset() {
		this.abortController?.abort();
		this.abortController = null;
		this.results = [];
		this.mode = 'general';
		this.scannedAt = null;
		this.pendingJD = null;
		this.jobDescription = '';
		this.isScoring = false;
		this.llmFallback = false;
		this.llmRetryAtMs = null;
		this.isFromHistory = false;
		this.previousScanForComparison = null;
		this.error = null;
	}
}

export const scoresStore = new ScoresStore();
