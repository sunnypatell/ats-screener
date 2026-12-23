import { browser } from '$app/environment';
import { env as publicEnv } from '$env/dynamic/public';
import type { ScoreResult } from '$engine/scorer/types';
import { firebaseConfigured, getFirebase } from '$lib/firebase';
import { logger } from '$lib/log';
import { parseSampleRate, shouldSample } from '$lib/sampling';
import { authStore } from './auth.svelte';

const MAX_HISTORY = 5;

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
	async loadHistory() {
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
		let entries: ScanHistoryEntry[] = [];
		this.historyLoading = true;
		try {
			const { db } = await getFirebase();
			const { collection, query, orderBy, limit, getDocs } = await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const q = query(scansRef, orderBy('timestamp', 'desc'), limit(MAX_HISTORY));
			const snapshot = await getDocs(q);

			entries = snapshot.docs.map((d) => ({
				id: d.id,
				...(d.data() as Omit<ScanHistoryEntry, 'id'>)
			}));
		} catch (err) {
			logger.warn('history.load_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
		// signed out or switched accounts meanwhile, the list belongs to someone else now
		if (authStore.user?.uid !== uid) return;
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
			const uid = authStore.user.uid;
			const { db } = await getFirebase();
			const { collection, addDoc } = await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const entry: Omit<ScanHistoryEntry, 'id'> = {
				timestamp: new Date().toISOString(),
				mode,
				averageScore: Math.round(results.reduce((s, r) => s + r.overallScore, 0) / results.length),
				passingCount: results.filter((r) => r.passesFilter).length,
				results,
				...(fileName && { fileName }),
				...(jobDescription && { jobDescriptionSnippet: jobDescription.slice(0, 200) })
			};

			// strip undefined values (Firestore rejects them)
			const sanitized = JSON.parse(JSON.stringify(entry));

			const docRef = await addDoc(scansRef, sanitized);
			logger.info('history.saved', { docId: docRef.id });

			// write to top-level scan_logs for admin visibility
			this.writeScanLog(sanitized, uid);

			if (authStore.user?.uid !== uid) return;
			const newEntry: ScanHistoryEntry = { id: docRef.id, ...sanitized };
			// a load during the write lists it already. twice would crash /history and prune one too many
			const others = this.scanHistory.filter((e) => e.id !== docRef.id);
			this.scanHistory = [newEntry, ...others].slice(0, MAX_HISTORY);
			await this.pruneHistory(uid);
		} catch (err) {
			logger.error('history.save_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	// deletes the scans older than the last one listed. a list that is not full yet has none
	private async pruneHistory(uid: string) {
		const oldestKept = this.scanHistory[MAX_HISTORY - 1]?.timestamp;
		if (!oldestKept) return;
		try {
			const { db } = await getFirebase();
			const { collection, getDocs, deleteDoc, query, orderBy, startAfter } =
				await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const overflow = await getDocs(
				query(scansRef, orderBy('timestamp', 'desc'), startAfter(oldestKept))
			);
			for (const d of overflow.docs) await deleteDoc(d.ref);
		} catch (err) {
			logger.warn('history.prune_failed', {
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	/** log scan to top-level scan_logs collection for admin browsing.
	 * sampled by PUBLIC_SCAN_LOG_SAMPLE_RATE (default 1.0). hashing on
	 * uid+timestamp keeps the decision deterministic and reproducible.
	 */
	private async writeScanLog(entry: Omit<ScanHistoryEntry, 'id'>, uid: string) {
		if (!shouldSample(`${uid}:${entry.timestamp}`, SCAN_LOG_SAMPLE_RATE)) return;
		try {
			const { db } = await getFirebase();
			const { setDoc, doc, serverTimestamp } = await import('firebase/firestore');
			const user = authStore.user;
			const now = new Date();
			// inverted timestamp so newest logs sort first in Firebase Console
			const inverted = (9999999999999 - now.getTime()).toString().padStart(13, '0');
			const docId = `0_${inverted}_${now.toISOString().slice(0, 10)}_${uid.slice(0, 6)}`;
			await setDoc(doc(db, 'scan_logs', docId), {
				uid,
				email: user?.email ?? null,
				displayName: user?.displayName ?? null,
				fileName: entry.fileName ?? null,
				mode: entry.mode,
				averageScore: entry.averageScore,
				passingCount: entry.passingCount,
				createdAt: serverTimestamp()
			});
		} catch {
			// non-critical, don't break the scan flow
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
			const { collection, getDocs, deleteDoc } = await import('firebase/firestore');
			const scansRef = collection(db, 'users', uid, 'scans');
			const snapshot = await getDocs(scansRef);
			for (const d of snapshot.docs) {
				await deleteDoc(d.ref);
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
