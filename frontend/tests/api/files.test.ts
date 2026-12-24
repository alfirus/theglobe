import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as listFiles } from '../../src/routes/api/files/+server';
import { GET as getFile } from '../../src/routes/api/files/[name]/+server';
import { call, getRequest } from '../helpers';

/**
 * /api/files (SvelteKit bridge, ADR-0002 Phase 1b): the same contract the Go
 * handler enforces — bare names only, containment after realpath, verified
 * open, extension allow-list + size cap, `.svg` served as text. Seeded
 * against a temp `GLOBE_FILES_ROOT` with an escaping symlink beside it.
 */

type FileHandler = (event: { request: Request; params: { name: string } }) => Promise<Response>;

let root: string;
let outside: string;

function callFile(name: string): Promise<Response> {
	return (getFile as unknown as FileHandler)({
		request: getRequest(`/api/files/${encodeURIComponent(name)}`),
		params: { name }
	});
}

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'globe-files-root-'));
	outside = fs.mkdtempSync(path.join(os.tmpdir(), 'globe-files-outside-'));
	fs.writeFileSync(path.join(root, 'a.txt'), 'hello');
	fs.writeFileSync(path.join(root, 'b.md'), '# Title\n');
	fs.writeFileSync(path.join(root, 'c.exe'), Buffer.from([0x4d, 0x5a]));
	fs.writeFileSync(path.join(root, 'x.svg'), '<svg onload="alert(1)"></svg>');
	fs.writeFileSync(path.join(outside, 'secret.txt'), 'SECRET');
	// Escaping symlink (must never list/serve) and internal alias (allowed).
	fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape.txt'));
	fs.symlinkSync(path.join(root, 'a.txt'), path.join(root, 'alias.txt'));
	fs.mkdirSync(path.join(root, 'subdir'));
	fs.writeFileSync(path.join(root, 'subdir', 'inner.txt'), 'inner');
	process.env.GLOBE_FILES_ROOT = root;
	delete process.env.GLOBE_FILES_MAX_BYTES;
});

afterEach(() => {
	delete process.env.GLOBE_FILES_ROOT;
	delete process.env.GLOBE_FILES_MAX_BYTES;
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(outside, { recursive: true, force: true });
});

describe('GET /api/files', () => {
	it('lists only servable top-level files, sorted, with content types', async () => {
		const res = await call(listFiles, getRequest('/api/files'));
		expect(res.status).toBe(200);
		const data = (await res.json()) as Array<{
			name: string;
			size: number;
			modified: string;
			contentType: string;
		}>;
		// c.exe (not allow-listed), escape.txt (escapes root) and subdir files
		// never appear; the internal alias symlink does.
		expect(data.map((f) => f.name)).toEqual(['a.txt', 'alias.txt', 'b.md', 'x.svg']);
		const a = data.find((f) => f.name === 'a.txt')!;
		expect(a.size).toBe(5);
		expect(a.contentType).toBe('text/plain; charset=utf-8');
		expect(Number.isNaN(Date.parse(a.modified))).toBe(false);
	});

	it('returns an empty list (200 []) when the root is missing', async () => {
		process.env.GLOBE_FILES_ROOT = path.join(root, 'no-such-dir');
		const res = await call(listFiles, getRequest('/api/files'));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual([]);
	});
});

describe('GET /api/files/:name', () => {
	it('serves an allow-listed file inline with nosniff', async () => {
		const res = await callFile('a.txt');
		expect(res.status).toBe(200);
		expect(await res.text()).toBe('hello');
		expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
		expect(res.headers.get('content-disposition')).toContain('inline');
	});

	it('serves .svg as text/plain, never image/svg+xml', async () => {
		const res = await callFile('x.svg');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
	});

	it('refuses an escaping symlink with 403 and never leaks the target', async () => {
		const res = await callFile('escape.txt');
		expect(res.status).toBe(403);
		const text = await res.text();
		expect(text).not.toContain('SECRET');
		expect(text).toContain('escapes the bridge root');
	});

	it('404s missing files and directories', async () => {
		expect((await callFile('missing.txt')).status).toBe(404);
		expect((await callFile('subdir')).status).toBe(404);
	});

	it('403s a non-allow-listed extension that exists on disk', async () => {
		const res = await callFile('c.exe');
		expect(res.status).toBe(403);
		expect(((await res.json()) as { error: string }).error).toBe('File type is not allowed');
	});

	it('400s non-bare names (traversal, separators, trailing dot)', async () => {
		for (const bad of ['..', '../secret.txt', 'a/b.txt', 'a.txt.', 'a\\b.txt']) {
			const res = await callFile(bad);
			expect(res.status, bad).toBe(400);
		}
	});

	it('enforces the size cap on list and direct fetch', async () => {
		process.env.GLOBE_FILES_MAX_BYTES = '4';
		const listRes = await call(listFiles, getRequest('/api/files'));
		const names = ((await listRes.json()) as Array<{ name: string }>).map((f) => f.name);
		expect(names).not.toContain('a.txt'); // 5 bytes > 4-byte cap

		const res = await callFile('a.txt');
		expect(res.status).toBe(413);
	});
});
