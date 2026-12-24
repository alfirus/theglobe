// The Globe — Electron shell.
//
// The app itself is the adapter-node build (`build/index.js`): this process
// starts that server on a stable loopback port and opens a window on it, so the
// packaged .app carries no separate server runtime — the Electron binary runs
// the server as a child (ELECTRON_RUN_AS_NODE).
//
// Window (#1, OpenUltron-scan follow-up): frameless + transparent floating
// shell. Transparency is a renderer contract, not just a flag — see
// ./windowConfig.js. The window starts opaque (splash readable) and the
// renderer flips itself transparent once its canvas runs with alpha
// (`window.__globeAlphaReady`, see #lib/glob/NeuralGlobe.svelte); drag
// regions are painted by the renderer (`-webkit-app-region: drag` in
// app.css). A tray icon + autostart toggle keep the floating globe
// reachable without a taskbar window.
import { app, BrowserWindow, dialog, Menu, nativeImage, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { getStablePort } from './port.js';
import { buildWindowOptions } from './windowConfig.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Pin the app name to the CURRENT effective value (package.json "name").
// Electron derives the userData path from the app name, so this path holds
// the settings file and all IndexedDB/localStorage history — renaming the
// package must never silently orphan them (same failure class as the
// random-port origin bug). Do not "fix" this to "The Globe" without a
// data migration: that would move userData and strand existing history.
app.setName('frontend');

const here = path.dirname(fileURLToPath(import.meta.url));
const START_TIMEOUT_MS = 30_000;

let serverProcess = null;
let mainWindow = null;
let tray = null;
let quitting = false;

/** `build/index.js` in dev, `Contents/Resources/server/index.js` when packaged. */
function serverEntry() {
	return app.isPackaged
		? path.join(process.resourcesPath, 'server', 'index.js')
		: path.join(here, '..', 'build', 'index.js');
}

/**
 * Port selection lives in ./port.js (unit-tested): the packaged server
 * binds a stable preferred port so the BrowserWindow origin — and with
 * it IndexedDB/localStorage — survives restarts. See port.js for why
 * stability is load-bearing and why the value must not drift.
 */

/** Resolve once the server answers HTTP, reject on timeout or early exit. */
function waitForServer(port, timeoutMs) {
	return new Promise((resolve, reject) => {
		const deadline = Date.now() + timeoutMs;
		let settled = false;
		const finish = (err) => {
			if (settled) return;
			settled = true;
			serverProcess?.off('exit', onExit);
			serverProcess?.off('error', onError);
			err ? reject(err) : resolve();
		};
		const onExit = (code) => finish(new Error(`server exited during startup (code ${code})`));
		const onError = (err) => finish(err);
		serverProcess?.once('exit', onExit);
		serverProcess?.once('error', onError);

		const attempt = () => {
			if (settled) return;
			const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
				res.resume();
				finish();
			});
			req.on('error', () => {
				if (Date.now() > deadline) {
					finish(new Error(`server did not respond within ${timeoutMs / 1000}s`));
				} else {
					setTimeout(attempt, 250);
				}
			});
		};
		attempt();
	});
}

async function startServer() {
	const entry = serverEntry();
	if (!existsSync(entry)) {
		throw new Error(`No production build found at ${entry} — run \`npm run build\` first.`);
	}

	// `.globe-settings.json` is written to process.cwd(); in the packaged app
	// cwd would be `/`, so pin it to the per-app data directory instead.
	const cwd = app.isPackaged ? app.getPath('userData') : process.cwd();
	mkdirSync(cwd, { recursive: true });

	const port = await getStablePort();

	// Voice input in the packaged app runs on the local Whisper engine
	// (embedded Chromium has no usable Web Speech backend — see
	// #lib/voiceEngine). Point the server at the shipped worker and, when
	// present, the dedicated STT venv interpreter; explicit shell env
	// (STT_WORKER / STT_PYTHON) always wins.
	const worker = app.isPackaged
		? path.join(process.resourcesPath, 'stt', 'stt_worker.py')
		: path.join(here, '..', 'scripts', 'stt_worker.py');
	const venvPython = path.join(
		homedir(),
		'.local',
		'share',
		'theglobe-stt',
		'venv',
		'bin',
		'python3'
	);

	const env = {
		...process.env,
		ELECTRON_RUN_AS_NODE: '1',
		NODE_ENV: 'production',
		HOST: '127.0.0.1',
		PORT: String(port),
		...(existsSync(worker) ? { STT_WORKER: worker } : {}),
		...(!process.env.STT_PYTHON && existsSync(venvPython) ? { STT_PYTHON: venvPython } : {}),
		// GUI-launched apps get a bare PATH; Piper (and brew-installed tools)
		// live outside it.
		PATH: `${process.env.PATH ?? ''}:/opt/homebrew/bin:/usr/local/bin`
	};

	serverProcess = spawn(process.execPath, [entry], {
		cwd,
		env,
		stdio: ['ignore', 'inherit', 'inherit']
	});

	await waitForServer(port, START_TIMEOUT_MS);
	return `http://127.0.0.1:${port}/`;
}

const LOADING_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>The Globe</title>
<style>html,body{height:100%;margin:0;background:#050b1a;color:#7fb3ff;font:16px/1.4 -apple-system,system-ui,sans-serif;display:grid;place-items:center}
.spinner{width:28px;height:28px;border:3px solid #16304f;border-top-color:#7fb3ff;border-radius:50%;animation:spin 0.9s linear infinite;margin:0 auto 14px}
@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div style="text-align:center"><div class="spinner"></div>Waking the Globe…</div></body></html>`;

function createWindow(alphaReady = false) {
	const win = new BrowserWindow(buildWindowOptions(alphaReady));
	mainWindow = win;

	win.webContents.setWindowOpenHandler(({ url: target }) => {
		shell.openExternal(target);
		return { action: 'deny' };
	});
	win.on('closed', () => {
		if (mainWindow === win) mainWindow = null;
	});

	// Frameless floating shell: closing the window hides to the tray
	// instead of quitting (the server child must never outlive the app,
	// and the tray is the way back). Quit happens via the tray menu or
	// Cmd/Ctrl+Q. The splash stays opaque; the renderer flips alpha on.
	win.on('close', (event) => {
		if (!quitting && tray) {
			event.preventDefault();
			win.hide();
		}
	});

	// Show the window with a splash, then swap in the app.
	win.webContents.once('did-finish-load', () => win.show());
	win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(LOADING_HTML)}`);
	return win;
}

/** Show/focus the floating window (recreates it if it was closed). */
function showWindow() {
	if (!mainWindow || mainWindow.isDestroyed()) {
		const win = createWindow(false);
		win.show();
		return;
	}
	if (mainWindow.isMinimized()) mainWindow.restore();
	mainWindow.show();
	mainWindow.focus();
}

/** Tray icon + menu: Show/Hide, always-on-top, autostart, Quit. */
function createTray() {
	const iconPath = path.join(here, 'tray-icon.png');
	let icon;
	try {
		icon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
	} catch {
		icon = nativeImage.createEmpty();
	}
	if (icon.isEmpty()) return; // no asset (dev checkout) — tray is optional

	tray = new Tray(icon);
	tray.setToolTip('The Globe');
	const rebuild = () => {
		const onTop = mainWindow && !mainWindow.isDestroyed() ? mainWindow.isAlwaysOnTop() : false;
		const login = app.getLoginItemSettings().openAtLogin;
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{
					label: mainWindow && mainWindow.isVisible() ? 'Hide Globe' : 'Show Globe',
					click: () => {
						if (mainWindow && mainWindow.isVisible()) mainWindow.hide();
						else showWindow();
					}
				},
				{
					label: 'Always on top',
					type: 'checkbox',
					checked: onTop,
					click: (item) => mainWindow?.setAlwaysOnTop(item.checked)
				},
				{
					label: 'Start at login',
					type: 'checkbox',
					checked: login,
					// Linux has no login-item API; the menu item stays visible
					// but Electron no-ops there (see windowConfig policy).
					click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked })
				},
				{ type: 'separator' },
				{
					label: 'Quit The Globe',
					click: () => {
						quitting = true;
						app.quit();
					}
				}
			])
		);
	};
	tray.on('click', () => showWindow());
	tray.on('right-click', rebuild);
	rebuild();
}

function showError(err) {
	const message = err instanceof Error ? err.message : String(err);
	// app.exit() skips before-quit, so stop the server child by hand.
	if (serverProcess && !serverProcess.killed) {
		serverProcess.kill('SIGTERM');
		serverProcess = null;
	}
	dialog.showErrorBox('The Globe', message);
	app.exit(1);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
	app.quit();
} else {
	app.on('second-instance', () => {
		showWindow();
	});

	app.whenReady().then(async () => {
		// Splash first, so something is on screen while the server boots.
		createWindow();
		createTray();
		try {
			const url = await startServer();
			if (mainWindow) await mainWindow.loadURL(url);
		} catch (err) {
			showError(err);
		}
	});

	app.on('activate', () => {
		// macOS dock click after a hide-to-tray: bring the globe back.
		showWindow();
	});

	app.on('window-all-closed', () => {
		// Quit on every platform when there is no tray to hide to: the Node
		// server child must not outlive the app. With a tray, closing hides.
		if (!tray) app.quit();
	});

	app.on('before-quit', () => {
		quitting = true;
		if (serverProcess && !serverProcess.killed) {
			serverProcess.kill('SIGTERM');
			serverProcess = null;
		}
	});
}
