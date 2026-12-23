// client-side job-description library. lets users save and recall JDs
// across sessions without any server infrastructure.
//
// persists to localStorage, one list per signed-in user. capped at 10 entries
// with FIFO eviction (oldest dropped first when the cap is exceeded).
// graceful fallback to in-memory-only when localStorage is unavailable
// (incognito, sandboxed iframes). one warn log per session on first failure.

import { browser } from '$app/environment';
import { logger } from '$lib/log';
import { authStore } from './auth.svelte';

const KEY = 'ats_jd_library';
const CAP = 10;

// people sharing a browser don't see each other's list. anonymous self-hosts keep the bare key
function storageKey(): string {
	const userId = authStore.ldapSub ?? authStore.user?.uid;
	return userId ? `${KEY}__${userId}` : KEY;
}

export interface JDEntry {
	id: string;
	label: string;
	content: string;
	savedAt: string;
}

class JDLibrary {
	// whether we already warned this session. stays above entries, whose initializer can set it
	private warnedAboutStorage = false;

	// ldap mode replaces the user object on every navigation, so depend on the key alone
	private key = $derived(storageKey());

	// re-read when the account changes. saves and removals assign over it until then
	entries = $derived<JDEntry[]>(this.read() ?? []);

	// null when storage is unavailable or corrupt, so callers can fall back to memory
	private read(): JDEntry[] | null {
		if (!browser) return null;
		try {
			const parsed: unknown = JSON.parse(localStorage.getItem(this.key) ?? '[]');
			if (!Array.isArray(parsed)) throw new Error('stored value is not an array');
			return parsed as JDEntry[];
		} catch (err) {
			this.warnOnce(err);
			return null;
		}
	}

	// re-read before a write so saves from another tab are not overwritten
	private latest(): JDEntry[] {
		return this.warnedAboutStorage ? this.entries : (this.read() ?? this.entries);
	}

	private warnOnce(err: unknown) {
		if (this.warnedAboutStorage) return;
		this.warnedAboutStorage = true;
		logger.warn('jd_library.storage_failed', {
			error: err instanceof Error ? err.message : String(err)
		});
	}

	private persist() {
		if (!browser) return;
		try {
			localStorage.setItem(this.key, JSON.stringify(this.entries));
		} catch (err) {
			this.warnOnce(err);
		}
	}

	get list(): JDEntry[] {
		return this.entries;
	}

	save(label: string, content: string): void {
		const trimmedLabel = label.trim();
		const trimmedContent = content.trim();
		if (!trimmedContent) return;

		const entry: JDEntry = {
			// not randomUUID, which is missing on plain http
			id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
			label: trimmedLabel || 'untitled',
			content: trimmedContent,
			savedAt: new Date().toISOString()
		};

		// prepend newest; evict oldest when over cap
		const updated = [entry, ...this.latest()];
		this.entries = updated.slice(0, CAP);
		this.persist();
	}

	remove(id: string): void {
		this.entries = this.latest().filter((e) => e.id !== id);
		this.persist();
	}

	clear(): void {
		this.entries = [];
		this.persist();
	}
}

export const jdLibrary = new JDLibrary();
