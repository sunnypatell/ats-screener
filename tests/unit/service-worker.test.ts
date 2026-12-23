import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// runs the real worker against a stubbed scope: the listeners it registers are captured and fed
// fake events, so these fail on behaviour and not on wording
vi.mock('$service-worker', () => ({
	version: 'v2',
	build: [
		'/_app/immutable/app.js',
		'/_app/immutable/assets/geist-latin.abc.woff2',
		'/_app/immutable/assets/geist-mono-latin.abc.woff2',
		'/_app/immutable/assets/geist-latin-ext.abc.woff2',
		'/_app/immutable/assets/geist-mono-cyrillic.abc.woff2'
	],
	files: [
		'/favicon.svg',
		'/og-image.png',
		'/thinking-bitmoji.webp',
		'/docs/index.html',
		'/docs/_astro/main.abc.css',
		'/docs/pagefind/pagefind.js',
		'/docs/pagefind/fragment/en_1.pf_fragment'
	]
}));

const ORIGIN = 'https://ats.example';
type Handler = (event: Record<string, unknown>) => void;
const handlers: Record<string, Handler> = {};
const cache = { addAll: vi.fn(async (_: string[]) => {}), put: vi.fn(async () => {}) };
const caches = {
	open: vi.fn(async (_: string) => cache),
	keys: vi.fn(async () => ['cache-v1', 'cache-v2']),
	delete: vi.fn(async (_: string) => true),
	match: vi.fn(async (_: Request): Promise<Response | undefined> => undefined)
};
const network = vi.fn(async (_: Request) => new Response('fresh'));
const skipWaiting = vi.fn(async () => {});
const claim = vi.fn(async () => {});

beforeEach(async () => {
	vi.resetModules();
	vi.stubGlobal('caches', caches);
	vi.stubGlobal('fetch', network);
	vi.stubGlobal('self', {
		addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
		skipWaiting,
		clients: { claim },
		location: { origin: ORIGIN }
	});
	await import('../../src/service-worker');
});
afterEach(() => vi.unstubAllGlobals());

async function lifecycle(type: 'install' | 'activate') {
	let done: unknown;
	handlers[type]({ waitUntil: (p: unknown) => (done = p) });
	await done;
}
// undefined means the worker left the request to the browser
function request(url: string, method = 'GET'): Promise<Response> | undefined {
	let answer: Promise<Response> | undefined;
	const event = { request: new Request(new URL(url, ORIGIN), { method }) };
	handlers.fetch({ ...event, respondWith: (p: Promise<Response>) => (answer = p) });
	return answer;
}

describe('service worker', () => {
	it('precaches the app shell, latin fonts and search runtime, not the docs site', async () => {
		await lifecycle('install');
		expect(caches.open).toHaveBeenCalledWith('cache-v2');
		expect(cache.addAll).toHaveBeenCalledWith([
			'/_app/immutable/app.js',
			'/_app/immutable/assets/geist-latin.abc.woff2',
			'/_app/immutable/assets/geist-mono-latin.abc.woff2',
			'/favicon.svg',
			'/docs/pagefind/pagefind.js'
		]);
		// without this a returning visitor stays on the previous worker
		expect(skipWaiting).toHaveBeenCalled();
	});

	it('drops the previous deploy cache on activate', async () => {
		await lifecycle('activate');
		expect(caches.delete.mock.calls).toEqual([['cache-v1']]);
		expect(claim).toHaveBeenCalled();
	});

	// a cached /api/analyze response would hand one visitor's score to the next
	it('never touches /api, mutations or other origins', () => {
		expect(request('/api/analyze')).toBeUndefined();
		expect(request('/api/version')).toBeUndefined();
		expect(request('/login', 'POST')).toBeUndefined();
		expect(request('https://fonts.gstatic.com/geist.woff2')).toBeUndefined();
	});

	it('serves hashed assets from cache without a request', async () => {
		caches.match.mockResolvedValueOnce(new Response('cached'));
		expect(await (await request('/_app/immutable/app.js'))!.text()).toBe('cached');
		expect(network).not.toHaveBeenCalled();
	});

	it('serves pages from the network, and the cached copy only when offline', async () => {
		caches.match.mockResolvedValue(new Response('cached'));
		expect(await (await request('/scanner'))!.text()).toBe('fresh');
		network.mockRejectedValueOnce(new TypeError('offline'));
		expect(await (await request('/scanner'))!.text()).toBe('cached');
	});

	it('is registered by sveltekit only, never a second time by hand', () => {
		// a manual register() with another `type` replaces kit's, so every page load reinstalls
		// the worker and downloads the whole precache again
		const srcDir = join(process.cwd(), 'src');
		const offenders = (readdirSync(srcDir, { recursive: true }) as string[])
			.filter((file) => /\.(svelte|ts|js|html)$/.test(file))
			.filter((file) =>
				/serviceWorker\s*\.\s*register\s*\(/.test(readFileSync(join(srcDir, file), 'utf-8'))
			);
		expect(offenders).toEqual([]);
	});
});
