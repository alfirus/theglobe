// Loopback port selection for the packaged server (extracted from main.js
// so the stability contract is unit-testable without booting Electron).
import net from 'node:net';

/**
 * Preferred loopback port for the packaged server.
 *
 * This MUST be stable across launches: the BrowserWindow talks to
 * `http://127.0.0.1:<port>`, and IndexedDB/localStorage are origin-scoped —
 * a random port per launch meant a brand-new empty origin (a fresh
 * `http_127.0.0.1_<port>.indexeddb.leveldb` per restart) and conversation
 * history that "disappeared" on every restart while the old databases
 * sat orphaned on disk. The single-instance lock already prevents two
 * packaged instances racing for the port; if something else holds it,
 * we fall back to an ephemeral port (history is per-launch then, but the
 * app still runs). Changing this value orphans the existing origin
 * database — treat it as a data migration, not a tweak.
 */
export const PREFERRED_PORT = 47817;

/**
 * Bound port of a listening probe server (`address()` is string|AddressInfo|null by type).
 * @param {import('node:net').Server} server
 */
function boundPort(server) {
	const addr = server.address();
	return typeof addr === 'object' && addr ? addr.port : null;
}

/** Any free loopback port (ephemeral) — the collision fallback. */
export function getFreePort() {
	return new Promise((resolve, reject) => {
		const probe = net.createServer();
		probe.once('error', reject);
		probe.listen(0, '127.0.0.1', () => {
			const port = boundPort(probe);
			probe.close((err) =>
				err || port === null
					? reject(err ?? new Error('probe server bound no port'))
					: resolve(port)
			);
		});
	});
}

/** The stable preferred port when free, else an ephemeral fallback. */
export function getStablePort() {
	return new Promise((resolve) => {
		const probe = net.createServer();
		probe.once('error', () => {
			// Preferred port taken — ephemeral fallback (see header note).
			getFreePort().then(resolve, () => resolve(PREFERRED_PORT));
		});
		probe.listen(PREFERRED_PORT, '127.0.0.1', () => {
			const port = boundPort(probe) ?? PREFERRED_PORT;
			probe.close(() => resolve(port));
		});
	});
}
