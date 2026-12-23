import type { RequestHandler } from './$types';
import { SESSION_COOKIE } from '$lib/server/auth/session';

// POST-only so a prefetch, <img>, or cross-site GET can never force a sign-out.
// clears the session cookie; the client then navigates. inert in firebase/none
// mode (no such cookie is ever set there).
export const POST: RequestHandler = async ({ cookies }) => {
	// kit marks the deletion secure by default, which browsers ignore on a plain http intranet host
	cookies.delete(SESSION_COOKIE, { path: '/', secure: false });
	return new Response(null, { status: 204 });
};
