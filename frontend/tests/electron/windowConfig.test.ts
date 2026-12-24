import { describe, expect, it } from 'vitest';
// Plain-JS Electron helper (same pattern as tests/electron-port.test.ts).
import { buildWindowOptions, isAlphaReady, windowBackground } from '../../electron/windowConfig.js';

/**
 * The floating-window contract (#1): the Electron shell is transparent only
 * when the renderer says it can paint over transparency. Until then the
 * window is opaque navy so boot text is always readable. These tests pin
 * the builder so a future refactor cannot silently drop `transparent` /
 * `frame`.
 */

describe('electron window policy', () => {
	it('is opaque until the renderer signals alpha readiness', () => {
		expect(windowBackground(undefined)).toBe('#050b1a');
		expect(windowBackground(false)).toBe('#050b1a');
		expect(windowBackground('yes')).toBe('#050b1a');
	});

	it('goes fully transparent once the renderer is alpha-ready', () => {
		expect(windowBackground(true)).toBe('#00000000');
	});

	it('isAlphaReady accepts only the literal readiness flag', () => {
		expect(isAlphaReady(true)).toBe(true);
		expect(isAlphaReady(1)).toBe(false);
		expect(isAlphaReady(undefined)).toBe(false);
	});

	it('builds a transparent frameless floating window', () => {
		const opts = buildWindowOptions(true);
		expect(opts.transparent).toBe(true);
		expect(opts.frame).toBe(false);
		expect(opts.hasShadow).toBe(false);
		expect(opts.backgroundColor).toBe('#00000000');
		expect(opts.title).toBe('The Globe');
	});

	it('builds an opaque window before readiness (splash fallback)', () => {
		const opts = buildWindowOptions(false);
		expect(opts.backgroundColor).toBe('#050b1a');
		// Transparency itself is a window-capability flag; the *background*
		// is what keeps pre-ready paints readable.
		expect(opts.transparent).toBe(true);
	});
});
