/**
 * Desktop-file bridge core (ADR-0002 Phase 1b, SvelteKit implementation).
 *
 * This is the TypeScript twin of `server/internal/files` (Go): same env
 * contract (`GLOBE_FILES_ROOT`, `GLOBE_FILES_EXT`, `GLOBE_FILES_MAX_BYTES`),
 * same security posture, so `/api/files` works in the packaged app and in
 * default dev — previously the route existed only on the Go server behind
 * the opt-in `GLOBE_USE_GO=1` proxy, leaving the shipped panel dead. The
 * Go server remains the Phase 3 target; keep the two implementations'
 * rules in sync (both are covered by tests asserting the same rejections).
 *
 * Rules:
 *   - Bare file names only: no separators, absolute paths, drive letters /
 *     ADS (`:`), CR/LF, `.`/`..`, or trailing dot/space (Windows mangling).
 *   - Full symlink resolution must stay inside the resolved bridge root.
 *   - Serving goes through a verified open: the opened handle's identity
 *     (dev+inode where available, plus size+mtime revalidation) must match
 *     the vetted resolution, so a symlink swap in between fails closed.
 *     (Verified open: see openResolvedFile.)
 *   - Only allow-listed extensions are listed or served, up to a size cap.
 *   - `.svg` is served as `text/plain` (never `image/svg+xml`): inline SVG
 *     can carry script.
 */
import type { Dirent, Stats } from 'node:fs';
import { open, readdir, realpath, stat, type FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export const DEFAULT_FILES_EXTS = 'pdf,png,jpg,jpeg,gif,webp,svg,txt,md,csv';
export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/** The requested name does not exist as a servable regular file (404). */
export class FileNotFoundError extends Error {
	constructor() {
		super('file not found');
		this.name = 'FileNotFoundError';
	}
}

/** The resolved path escapes the bridge root (403). */
export class FileEscapeError extends Error {
	constructor() {
		super('file escapes the bridge root');
		this.name = 'FileEscapeError';
	}
}

/** The supplied name is not a bare, canonical file name (400). */
export class InvalidFileNameError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'InvalidFileNameError';
	}
}

/** Bridge root: `GLOBE_FILES_ROOT`, else `~/Desktop` ('' mirrors Go: empty bridge). */
export function bridgeRoot(): string {
	const v = (process.env.GLOBE_FILES_ROOT ?? '').trim();
	if (v) return v;
	const home = homedir();
	if (!home.trim()) return '';
	return path.join(home, 'Desktop');
}

/** Allow-listed extensions (lowercase, no leading dots) from `GLOBE_FILES_EXT`. */
export function allowedExts(): Set<string> {
	const raw = (process.env.GLOBE_FILES_EXT ?? '').trim() || DEFAULT_FILES_EXTS;
	const out = new Set<string>();
	for (const part of raw.split(',')) {
		const e = part.trim().replace(/^\./, '').toLowerCase();
		if (e) out.add(e);
	}
	return out;
}

/** Per-file size cap from `GLOBE_FILES_MAX_BYTES`; garbage fails closed to the default. */
export function maxBytes(): number {
	const raw = (process.env.GLOBE_FILES_MAX_BYTES ?? '').trim();
	if (raw) {
		const n = Number(raw);
		if (Number.isInteger(n) && n > 0) return n;
	}
	return DEFAULT_MAX_BYTES;
}

/** Extension of a bare name, Go `filepath.Ext` semantics (dotfiles count). */
function extOf(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * Content-Type for `name`, or `null` when its extension is not allow-listed.
 * `.svg` is deliberately `text/plain`; operator-added extensions without a
 * mapping serve as opaque `application/octet-stream`, never sniffed.
 */
export function contentTypeFor(name: string): string | null {
	switch (extOf(name)) {
		case 'pdf':
			return 'application/pdf';
		case 'png':
			return 'image/png';
		case 'jpg':
		case 'jpeg':
			return 'image/jpeg';
		case 'gif':
			return 'image/gif';
		case 'webp':
			return 'image/webp';
		case 'svg':
		case 'txt':
			return 'text/plain; charset=utf-8';
		case 'md':
			return 'text/markdown; charset=utf-8';
		case 'csv':
			return 'text/csv; charset=utf-8';
	}
	return allowedExts().has(extOf(name)) ? 'application/octet-stream' : null;
}

function validateName(name: string): void {
	if (!name.trim()) throw new InvalidFileNameError('empty file name');
	if (/[/\\]/.test(name))
		throw new InvalidFileNameError('file name must not contain path separators');
	if (path.isAbsolute(name) || name.includes(':'))
		throw new InvalidFileNameError('file name must be a bare file name');
	if (name === '.' || name === '..')
		throw new InvalidFileNameError('file name must be a bare file name');
	if (/[\r\n]/.test(name)) throw new InvalidFileNameError('file name contains control characters');
	if (name.endsWith('.') || name.endsWith(' '))
		throw new InvalidFileNameError('file name must not end with a dot or space');
	if (path.basename(name) !== name) throw new InvalidFileNameError('file name is not canonical');
}

async function resolveFile(root: string, name: string): Promise<{ resolved: string; stat: Stats }> {
	validateName(name);
	if (!root.trim()) throw new FileNotFoundError();
	const absRoot = path.resolve(root);
	let resolvedRoot: string;
	try {
		resolvedRoot = await realpath(absRoot);
	} catch {
		throw new FileNotFoundError();
	}
	let resolved: string;
	try {
		resolved = await realpath(path.join(absRoot, name));
	} catch {
		throw new FileNotFoundError();
	}
	const rel = path.relative(resolvedRoot, resolved);
	if (rel === '..' || rel.startsWith(`..${path.sep}`)) throw new FileEscapeError();
	let st: Stats;
	try {
		st = await stat(resolved);
	} catch {
		throw new FileNotFoundError();
	}
	if (!st.isFile()) throw new FileNotFoundError();
	return { resolved, stat: st };
}

/**
 * Resolve then open as one verified step (TOCTOU Point 2-5): the bytes are
 * served from the opened handle, and the handle must prove it is still the
 * file `resolveFile` vetted — same dev+inode where the OS exposes them,
 * plus identical size and mtime — or the open fails closed as not-found.
 */
export async function openResolvedFile(
	root: string,
	name: string
): Promise<{ handle: FileHandle; stat: Stats }> {
	const { resolved, stat: info } = await resolveFile(root, name);
	let handle: FileHandle;
	try {
		handle = await open(resolved, 'r');
	} catch {
		throw new FileNotFoundError();
	}
	let fi: Stats;
	try {
		fi = await handle.stat();
	} catch {
		await handle.close();
		throw new FileNotFoundError();
	}
	const sameId =
		info.dev && info.ino ? fi.dev === info.dev && fi.ino === info.ino : fi.size === info.size;
	if (!fi.isFile() || !sameId || fi.size !== info.size || fi.mtimeMs !== info.mtimeMs) {
		await handle.close();
		throw new FileNotFoundError();
	}
	return { handle, stat: fi };
}

export interface BridgeFileEntry {
	name: string;
	size: number;
	modified: string;
	contentType: string;
}

/**
 * Servable files at the top of `root`: regular files, allow-listed
 * extension, within the size cap, resolvable without escaping. A missing
 * or unreadable root yields an empty list (200 with []), never an error.
 */
export async function listFiles(root: string): Promise<BridgeFileEntry[]> {
	if (!root.trim()) return [];
	const allowed = allowedExts();
	const cap = maxBytes();
	let entries: Dirent<string>[];
	try {
		entries = await readdir(root, { withFileTypes: true });
	} catch {
		return [];
	}
	const out: BridgeFileEntry[] = [];
	for (const entry of entries) {
		if (entry.isDirectory()) continue;
		const name = entry.name;
		if (!allowed.has(extOf(name))) continue;
		const contentType = contentTypeFor(name);
		if (!contentType) continue;
		try {
			const { stat: st } = await resolveFile(root, name);
			if (st.size > cap) continue;
			out.push({ name, size: st.size, modified: st.mtime.toISOString(), contentType });
		} catch {
			/* unresolvable (escaping symlink, race) — skipped, never surfaced */
		}
	}
	out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return out;
}
