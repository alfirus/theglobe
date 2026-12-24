import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertApiRequest } from '#lib/config';
import { checkRateLimit } from '#lib/rateLimit';
import {
	FileEscapeError,
	FileNotFoundError,
	InvalidFileNameError,
	bridgeRoot,
	contentTypeFor,
	maxBytes,
	openResolvedFile
} from '#lib/server/files';
import { errorFields, logEvent } from '#lib/log';

/**
 * GET /api/files/:name — one bridge file's bytes, inline for viewable types.
 * Guard first, then the shared hardened resolution in `#lib/server/files`
 * (bare names only, containment after realpath, SameFile-verified open,
 * extension allow-list, size cap, `.svg` as text/plain). Error copy mirrors
 * the Go bridge: 404 not found / 403 escapes root / 400 invalid name.
 */
export const GET: RequestHandler = async ({ request, params }) => {
	const denied = assertApiRequest(request);
	if (denied) return denied;

	const limited = checkRateLimit('files');
	if (limited) return limited;

	const name = params.name ?? '';
	let opened: Awaited<ReturnType<typeof openResolvedFile>>;
	try {
		opened = await openResolvedFile(bridgeRoot(), name);
	} catch (err) {
		if (err instanceof FileNotFoundError) {
			return json({ error: 'File not found' }, { status: 404 });
		}
		if (err instanceof FileEscapeError) {
			return json({ error: 'File escapes the bridge root' }, { status: 403 });
		}
		if (err instanceof InvalidFileNameError) {
			return json({ error: 'Invalid file name' }, { status: 400 });
		}
		logEvent('files', 'open_failed', errorFields(err), 'error');
		return json({ error: 'Could not read the file' }, { status: 500 });
	}

	const { handle, stat } = opened;
	try {
		const contentType = contentTypeFor(name);
		if (!contentType) {
			return json({ error: 'File type is not allowed' }, { status: 403 });
		}
		if (stat.size > maxBytes()) {
			return json({ error: 'File exceeds the size limit' }, { status: 413 });
		}
		const bytes = await handle.readFile();
		// Header-injection safe: strip the characters Go strips, then send the
		// RFC 5987 form alongside the quoted one.
		const safe = name.replaceAll('"', '').replaceAll('\r', '').replaceAll('\n', '');
		return new Response(new Uint8Array(bytes), {
			headers: {
				'Content-Type': contentType,
				'Content-Disposition': `inline; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name)}`,
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} finally {
		await handle.close().catch(() => {});
	}
};
