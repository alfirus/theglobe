import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { PREFERRED_PORT, getFreePort, getStablePort } from '../electron/port.js';

/**
 * The packaged app's origin must be stable across launches (IndexedDB +
 * localStorage are origin-scoped; a random port per launch silently
 * orphaned conversation history — see electron/port.js). These tests pin
 * the contract: preferred port wins when free, ephemeral only when taken.
 */

const openServers: net.Server[] = [];

async function occupy(port: number): Promise<net.Server> {
	const server = net.createServer();
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, '127.0.0.1', () => resolve());
	});
	openServers.push(server);
	return server;
}

afterEach(async () => {
	for (const s of openServers.splice(0)) {
		await new Promise<void>((resolve) => s.close(() => resolve()));
	}
});

describe('electron port selection', () => {
	it('pins the preferred port (changing it orphans the origin database)', () => {
		expect(PREFERRED_PORT).toBe(47817);
	});

	it('returns the preferred port when it is free', async () => {
		// Environment-independent: on a dev machine the packaged app itself
		// may hold 47817 — then fallback (not the preferred port) is correct.
		let server: net.Server | null = null;
		try {
			server = await occupy(PREFERRED_PORT);
		} catch {
			server = null; // held by someone else (e.g. the running app)
		}
		if (!server) {
			expect(await getStablePort()).not.toBe(PREFERRED_PORT);
			return;
		}
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await expect(getStablePort()).resolves.toBe(PREFERRED_PORT);
	});

	it('falls back to a usable ephemeral port when the preferred is taken', async () => {
		try {
			await occupy(PREFERRED_PORT);
		} catch {
			/* already held externally — same fallback expectation */
		}
		const port = await getStablePort();
		expect(port).not.toBe(PREFERRED_PORT);
		expect(port).toBeGreaterThan(0);
		// The fallback must actually be bindable by the server child.
		const probe = await occupy(port);
		expect(probe.listening).toBe(true);
	});

	it('getFreePort returns a nonzero ephemeral port', async () => {
		const port = await getFreePort();
		expect(port).toBeGreaterThan(0);
		expect(port).not.toBe(PREFERRED_PORT);
	});
});
