import { describe, expect, it } from 'vitest';
import {
	isElectronUserAgent,
	resolveInitialVoiceEngine,
	shouldFailoverToLocal
} from '#lib/voiceEngine';

const ELECTRON_UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) TheGlobe/0.0.1 Chrome/138.0.0.0 Electron/45.8.2 Safari/537.36';
const CHROME_UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
const FIREFOX_UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:140.0) Gecko/20100101 Firefox/140.0';

describe('isElectronUserAgent', () => {
	it('detects the packaged Electron renderer', () => {
		expect(isElectronUserAgent(ELECTRON_UA)).toBe(true);
	});

	it('does not match Chrome or Firefox', () => {
		expect(isElectronUserAgent(CHROME_UA)).toBe(false);
		expect(isElectronUserAgent(FIREFOX_UA)).toBe(false);
		expect(isElectronUserAgent('')).toBe(false);
	});
});

describe('resolveInitialVoiceEngine', () => {
	it('probes local Whisper in Electron even though SpeechRecognition exists', () => {
		// The packaged-app bug: constructor present ≠ service usable.
		expect(
			resolveInitialVoiceEngine({ userAgent: ELECTRON_UA, hasWebSpeech: true, hasRecorder: true })
		).toBe('probe-whisper');
	});

	it('uses the local Whisper engine in real Chrome too (no Google speech service)', () => {
		expect(
			resolveInitialVoiceEngine({ userAgent: CHROME_UA, hasWebSpeech: true, hasRecorder: true })
		).toBe('probe-whisper');
	});

	it('probes Whisper when Web Speech is absent but recording is possible', () => {
		expect(
			resolveInitialVoiceEngine({
				userAgent: FIREFOX_UA,
				hasWebSpeech: false,
				hasRecorder: true
			})
		).toBe('probe-whisper');
	});

	it('reports none when neither engine exists', () => {
		expect(
			resolveInitialVoiceEngine({
				userAgent: FIREFOX_UA,
				hasWebSpeech: false,
				hasRecorder: false
			})
		).toBe('none');
	});
});

describe('shouldFailoverToLocal', () => {
	it('fails over only on the network error (unreachable cloud backend)', () => {
		expect(shouldFailoverToLocal('network')).toBe(true);
	});

	it('does not fail over on user/environment errors', () => {
		for (const code of ['no-speech', 'not-allowed', 'audio-capture', 'aborted', undefined, null]) {
			expect(shouldFailoverToLocal(code)).toBe(false);
		}
	});
});
