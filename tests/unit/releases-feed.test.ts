import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { GET } from '../../src/routes/releases.xml/+server';

// the feed parses CHANGELOG.md headings with a regex, and a typo in one yields a valid but empty
// (or stale) feed with no error anywhere
describe('/releases.xml', () => {
	it('leads with the version in package.json', async () => {
		const url = new URL('https://ats.example/releases.xml');
		const xml = await (await GET({ url, request: new Request(url) } as never)).text();
		const titles = [...xml.matchAll(/<title>ATS Screener v([^<]+)<\/title>/g)].map((m) => m[1]);
		expect(titles[0]).toBe(pkg.version);
		expect(titles).toContain('0.5.1');
	});
});
