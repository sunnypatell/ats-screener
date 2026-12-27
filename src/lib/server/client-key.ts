// the key a client is rate limited by. an ipv6 user owns a whole /64, so counting full
// addresses would hand out a fresh limit per request
export function clientKey(address: string | undefined): string {
	// adapter-node reports no address on a unix socket
	if (!address) return 'unknown';
	const raw = address.trim().toLowerCase();
	// some proxies append the client port, which changes with every connection
	const ip = raw
		.replace(/^\[([^\]]+)\](:\d+)?$/, '$1')
		.replace(/^([\d.]+):\d+$/, '$1')
		.replace(/%.*$/, '');
	if (!ip.includes(':')) return ip.slice(0, 64);

	let host: string;
	try {
		host = new URL(`http://[${ip}]`).hostname.slice(1, -1);
	} catch {
		return ip.slice(0, 64);
	}
	const [head, tail] = host.split('::');
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
	// ::ffff:1.2.3.4 is an ipv4 client on a dual-stack socket
	if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
		return groups
			.slice(6)
			.map((g) => parseInt(g, 16))
			.flatMap((n) => [n >> 8, n & 255])
			.join('.');
	}
	// a private /64 is a whole company network, not one client
	if (/^(f[cd]|fe[89ab])/.test(host)) return host;
	return `${groups.slice(0, 4).join(':')}::/64`;
}
