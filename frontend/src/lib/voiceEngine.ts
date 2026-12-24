/**
 * Voice-engine selection for the composer (pure, unit-testable).
 *
 * The composer's mic has two engines: the browser's Web Speech API
 * (`web-speech`, Chromium/network-backed) and the local Whisper recorder
 * (`whisper`, MediaRecorder → POST /api/stt). The trap: embedded Chromium
 * shells (the packaged Electron app) *expose* the SpeechRecognition
 * constructor but cannot reach Google's speech backend — Electron's
 * Chromium ships no Google API key for speech (Chrome does) — so every
 * utterance fails with error code `network`. Selecting Web Speech merely
 * because the constructor exists therefore dead-ends the packaged app.
 */

export type VoiceEngineChoice = 'web-speech' | 'probe-whisper' | 'none';

/** True when the UA is an Electron renderer (packaged desktop shell). */
export function isElectronUserAgent(userAgent: string): boolean {
	return /Electron\//i.test(userAgent);
}

/**
 * Initial engine choice at mount.
 *
 * - Electron shell → probe the local Whisper engine first; Web Speech is
 *   not usable there (see header) even though the constructor exists.
 * - Real Chromium (Chrome/Edge) → Web Speech, the primary path.
 * - No Web Speech but a recorder exists → probe Whisper (Firefox/Safari).
 * - Neither → nothing usable.
 */
export function resolveInitialVoiceEngine(opts: {
	userAgent: string;
	hasWebSpeech: boolean;
	hasRecorder: boolean;
}): VoiceEngineChoice {
	if (isElectronUserAgent(opts.userAgent)) return 'probe-whisper';
	if (opts.hasWebSpeech) return 'web-speech';
	if (opts.hasRecorder) return 'probe-whisper';
	return 'none';
}

/**
 * A Web Speech `network` failure means the cloud speech backend is
 * unreachable from this renderer (Electron key-less Chromium, blocked
 * egress, …) — the one error where trying the local engine is the right
 * recovery rather than just reporting and stopping.
 */
export function shouldFailoverToLocal(errorCode: unknown): boolean {
	return errorCode === 'network';
}
