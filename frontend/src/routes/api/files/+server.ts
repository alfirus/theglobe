import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertApiRequest } from '#lib/config';
import { checkRateLimit } from '#lib/rateLimit';
import { bridgeRoot, listFiles } from '#lib/server/files';

/**
 * GET /api/files — list the servable bridge files (`GLOBE_FILES_ROOT`,
 * default the owner's Desktop). SvelteKit implementation of the ADR-0002
 * Phase 1b surface so it works in the packaged app and default dev; the Go
 * server's twin handler serves the same contract after the Phase 3 cutover
 * (and when `GLOBE_USE_GO=1` proxies `/api` there in dev). Read-only.
 */
export const GET: RequestHandler = async ({ request }) => {
	const denied = assertApiRequest(request);
	if (denied) return denied;

	const limited = checkRateLimit('files-list');
	if (limited) return limited;

	return json(await listFiles(bridgeRoot()));
};
