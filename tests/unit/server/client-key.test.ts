import { describe, expect, it } from 'vitest';
import { clientKey } from '../../../src/lib/server/client-key';

describe('clientKey', () => {
	it.each([
		['203.0.113.7', '203.0.113.7'],
		[' 203.0.113.7:51234 ', '203.0.113.7'],
		['::ffff:203.0.113.7', '203.0.113.7'],
		['[::ffff:cb00:7107]:443', '203.0.113.7'],
		['2001:DB8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
		['2001:db8:1:2::9', '2001:db8:1:2::/64'],
		['[2001:db8:1:2::9]:51234', '2001:db8:1:2::/64'],
		['2001:db8::9', '2001:db8:0:0::/64'],
		// a company network is one private /64, so each machine counts alone
		['fe80::1%en0', 'fe80::1'],
		['fd12:3456:789a:1:0:0:0:5', 'fd12:3456:789a:1::5'],
		// adapter-node on a unix socket
		[undefined, 'unknown'],
		['::1', '0:0:0:0::/64'],
		['not:an:address', 'not:an:address']
	])('%s counts as %s', (address, key) => expect(clientKey(address)).toBe(key));

	it('never keeps more than a short key', () => {
		expect(clientKey('x'.repeat(5000))).toHaveLength(64);
	});
});
