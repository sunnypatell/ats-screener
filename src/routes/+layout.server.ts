import type { LayoutServerLoad } from './$types';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { resolveAuthMode } from '$lib/server/auth/config';

// surface the resolved auth mode + the server-validated user (ldap mode only)
// to the whole client tree. in firebase/none mode `user` is null and the client
// ignores it: firebase keeps using its client SDK, none stays anonymous. nothing
// in the app is prerendered, so reading locals here introduces no build conflict.
// outside ldap mode the cdn shares this html between visitors, so return nothing per-visitor there
export const load: LayoutServerLoad = async ({ locals, url }) => {
	const authMode = resolveAuthMode({ ...env, ...publicEnv });
	// reading the path reruns this on every navigation, so a session that ended elsewhere is noticed
	if (authMode === 'ldap') void url.pathname;
	return { authMode, user: locals.user };
};
