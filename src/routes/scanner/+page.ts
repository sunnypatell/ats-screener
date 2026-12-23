import type { PageLoad } from './$types';
import { redirect } from '@sveltejs/kit';

// ldap mode only, firebase and none are gated on the client
export const load: PageLoad = async ({ parent }) => {
	const { authMode, user } = await parent();
	if (authMode === 'ldap' && !user) throw redirect(303, '/login');
};
