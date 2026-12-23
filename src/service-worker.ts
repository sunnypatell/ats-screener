/// <reference lib="webworker" />

// service worker for the ats screener pwa.
//
// - precached on install, served cache-first: the hashed app chunks, the latin fonts, the static
//   files the app shell renders, and the pagefind runtime behind the navbar search.
// - fingerprinted docs assets: cache-first, filled on first use.
// - /api/* and cross-origin: never intercepted. a cached /api/analyze response would hand
//   one visitor's score to the next.
// - every other same-origin GET: network-first, cached copy as the offline fallback.
//
// `version` changes on each deploy, so activate drops the previous deploy's cache.

import { build, files, version } from '$service-worker';

declare const self: ServiceWorkerGlobalScope;

const CACHE_NAME = `cache-${version}`;

// static files the app shell itself renders, so they have to be there offline
const SHELL_FILES = new Set(['/favicon.svg', '/manifest.webmanifest']);

// what pagefind loads when the search modal opens. local, so the first search is instant
const SEARCH_RUNTIME =
	/^\/docs\/pagefind\/(pagefind\.js|pagefind-worker\.js|wasm\.en\.pagefind|[^/]+\.pf_meta|index\/[^/]+\.pf_index)$/;

// astro and pagefind put a content hash in these names, so a cached copy is never stale
const FINGERPRINTED = /^\/docs\/(_astro|pagefind\/fragment|pagefind\/index)\//;

// a latin page never asks for the other subsets, so they load on demand
const LATIN_FONT = /\/geist-(mono-)?latin\.[^/]+\.woff2$/;

// `files` is all of static/, which includes the whole built docs site. precaching all of it
// cost ~100 requests per install, mostly html copies no page ever requests at those urls
const PRECACHE_URLS = new Set([
	...build.filter((file) => !file.endsWith('.woff2') || LATIN_FONT.test(file)),
	...files.filter((file) => SHELL_FILES.has(file) || SEARCH_RUNTIME.test(file))
]);

self.addEventListener('install', (event: ExtendableEvent) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll([...PRECACHE_URLS]))
			// take over without waiting for every open tab to close
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event: ExtendableEvent) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
			)
			.then(() => self.clients.claim())
	);
});

function store(request: Request, response: Response): void {
	// put() rejects partial responses
	if (!response.ok || response.status === 206) return;
	const copy = response.clone();
	void caches
		.open(CACHE_NAME)
		.then((cache) => cache.put(request, copy))
		.catch(() => {});
}

async function cacheFirst(request: Request): Promise<Response> {
	const cached = await caches.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	store(request, response);
	return response;
}

async function networkFirst(request: Request): Promise<Response> {
	try {
		const response = await fetch(request);
		store(request, response);
		return response;
	} catch {
		const cached = await caches.match(request);
		return (
			cached ??
			new Response(
				'<!doctype html><html><head><title>offline</title></head>' +
					'<body><h1>you are offline</h1>' +
					'<p>ats screener requires a network connection to analyze your resume. ' +
					'please reconnect and try again.</p></body></html>',
				{
					status: 503,
					headers: { 'Content-Type': 'text/html; charset=utf-8' }
				}
			)
		);
	}
}

self.addEventListener('fetch', (event: FetchEvent) => {
	const { request } = event;
	const url = new URL(request.url);

	// mutations go straight to the network, caching them would drop side effects
	if (request.method !== 'GET') return;

	if (url.pathname.startsWith('/api/')) return;

	if (url.origin !== self.location.origin) return;

	if (PRECACHE_URLS.has(url.pathname) || FINGERPRINTED.test(url.pathname)) {
		event.respondWith(cacheFirst(request));
		return;
	}

	event.respondWith(networkFirst(request));
});
