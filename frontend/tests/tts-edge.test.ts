import { describe, expect, it } from 'vitest';
import {
	edgeTtsCandidates,
	isSupportedEdgeTtsVersion,
	parseEdgeTtsVersion
} from '../src/lib/server/tts';

/**
 * Edge-TTS CLI resolution guards (the 7.2.8 incident): Microsoft broke old
 * clients server-side with 403s, and oldest-first candidate probing let a
 * stale Python 3.9 user install shadow current ones. Newest must win, and
 * the version floor must reject known-broken releases.
 */
describe('edgeTtsCandidates — newest Python user install wins', () => {
	it('orders Python 3.14 before 3.9', () => {
		const list = edgeTtsCandidates('/home/tester', '');
		const i14 = list.findIndex((p) => p.includes('/3.14/'));
		const i9 = list.findIndex((p) => p.includes('/3.9/'));
		expect(i14).toBeGreaterThanOrEqual(0);
		expect(i9).toBeGreaterThanOrEqual(0);
		expect(i14).toBeLessThan(i9);
		expect(list[0]).toContain('/3.14/');
	});

	it('puts the running Python version first without duplicating it', () => {
		const list = edgeTtsCandidates('/home/tester', '3.12');
		expect(list[0]).toContain('/3.12/');
		expect(list.filter((p) => p.includes('/3.12/'))).toHaveLength(1);
	});

	it('falls back to ~/.local/bin and Homebrew after user installs', () => {
		const list = edgeTtsCandidates('/home/tester', '');
		expect(list).toContain('/home/tester/.local/bin/edge-tts');
		expect(list).toContain('/opt/homebrew/bin/edge-tts');
		expect(list[list.length - 1]).toBe('/usr/local/bin/edge-tts');
	});
});

describe('edge-tts version parsing + floor', () => {
	it('parses `edge-tts --version` output', () => {
		expect(parseEdgeTtsVersion('edge-tts 7.4.2\n')).toBe('7.4.2');
		expect(parseEdgeTtsVersion('edge-tts 6.1.19')).toBe('6.1.19');
		expect(parseEdgeTtsVersion('no version here')).toBeNull();
		expect(parseEdgeTtsVersion('')).toBeNull();
	});

	it('rejects the known-broken 7.2.8 line and accepts current releases', () => {
		expect(isSupportedEdgeTtsVersion('7.2.8')).toBe(false);
		expect(isSupportedEdgeTtsVersion('7.2.99')).toBe(false);
		expect(isSupportedEdgeTtsVersion('7.3.0')).toBe(true);
		expect(isSupportedEdgeTtsVersion('7.4.2')).toBe(true);
		expect(isSupportedEdgeTtsVersion('8.0.0')).toBe(true);
	});
});
