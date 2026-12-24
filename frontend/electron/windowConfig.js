// Pure window-policy helpers for the Electron shell (extracted from main.js
// so the transparent-window contract is unit-testable without booting
// Electron — same pattern as port.js).
//
// #1 (from the OpenUltron scan): the packaged shell used to be a fully
// opaque 1280x860 window. The target is a floating transparent window that
// lives on the wallpaper like a companion organism (BLUEPRINT phase 6).
//
// Transparency here is a *renderer* contract, not just a BrowserWindow
// flag: the window goes transparent only when the SvelteKit app painted
// itself (the renderer sets `window.__globeAlphaReady = true` once its
// canvas runs with alpha). Until then — splash, boot failure, browser-tab
// dev — the window stays opaque so text always renders on a readable
// background. The policy below is the single place that decides that.

/** Splash/boot backgrounds: opaque navy, matching the app's --hud-navy. */
export const OPAQUE_BACKGROUND = '#050b1a';
/** The fully transparent window background (Electron RGBA hex). */
export const TRANSPARENT_BACKGROUND = '#00000000';

/**
 * Whether the renderer has signalled it can render over transparency.
 * @param {unknown} flag - `window.__globeAlphaReady` from the renderer
 */
export function isAlphaReady(flag) {
	return flag === true;
}

/**
 * Electron backgroundColor for the next window state.
 * @param {unknown} alphaReady - renderer readiness flag (see above)
 */
export function windowBackground(alphaReady) {
	return isAlphaReady(alphaReady) ? TRANSPARENT_BACKGROUND : OPAQUE_BACKGROUND;
}

/**
 * BrowserWindow options for The Globe's floating shell.
 *
 * `transparent: true` + `frame: false` are the point of the change; the
 * drag region is the renderer's own job (`-webkit-app-region: drag` in
 * app.css, gated on this same readiness signal), so no titlebar is needed.
 * `hasShadow: false` keeps the invisible parts from casting a window
 * shadow on the desktop.
 *
 * @param {unknown} alphaReady
 */
export function buildWindowOptions(alphaReady) {
	return {
		width: 1280,
		height: 860,
		minWidth: 720,
		minHeight: 480,
		backgroundColor: windowBackground(alphaReady),
		transparent: true,
		frame: false,
		hasShadow: false,
		title: 'The Globe',
		autoHideMenuBar: true,
		show: false,
		webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
	};
}

/**
 * Tray/autostart policy: the floating window quits with the app; hiding to
 * the tray is the user's call later (BLUEPRINT defers tray behaviours).
 * This helper exists so a future tray toggle has one tested home.
 * @param {string} platform
 * @param {boolean} openAtLogin
 */
export function shouldOpenAtLogin(platform, openAtLogin) {
	return Boolean(openAtLogin) && platform !== 'linux';
}
