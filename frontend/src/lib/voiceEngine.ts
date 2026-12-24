/**
 * Voice-engine selection for the composer (pure, unit-testable).
 *
 * Local-first voice (#2): the ONLY speech engine is the server-side local
 * Whisper recorder (`whisper`, MediaRecorder → POST /api/stt). The browser
 * Web Speech API is deliberately NOT used anymore — in Chromium it is a
 * Google-backed network service (and in the packaged Electron shell it is
 * a dead end: the embedded Chromium ships no Google speech API key, so
 * every utterance failed with `network`). One engine, fully offline:
 * what you say never leaves this machine except as text to the LLM
 * provider you configured.
 *
 * `web-speech` remains in the choice union only as a legacy value older
 * builds may still hold in state; nothing resolves to it now.
 */

export type VoiceEngineChoice = 'web-speech' | 'probe-whisper' | 'none';

/** True when the UA is an Electron renderer (packaged desktop shell). */
export function isElectronUserAgent(userAgent: string): boolean {
	return /Electron\//i.test(userAgent);
}

/**
 * Initial engine choice at mount.
 *
 * - A recorder exists → probe the local Whisper engine (everywhere:
 *   Electron shell, Chrome/Edge, Firefox/Safari — no Google speech).
 * - No recorder → nothing usable.
 */
export function resolveInitialVoiceEngine(opts: {
	userAgent: string;
	hasWebSpeech: boolean;
	hasRecorder: boolean;
}): VoiceEngineChoice {
	if (opts.hasRecorder) return 'probe-whisper';
	return 'none';
}

/**
 * A Web Speech `network` failure means the cloud speech backend is
 * unreachable from this renderer (Electron key-less Chromium, blocked
 * egress, …) — the one error where trying the local engine is the right
 * recovery rather than just reporting and stopping. Kept for the legacy
 * recognition handler; new code paths are local-Whisper-only.
 */
export function shouldFailoverToLocal(errorCode: unknown): boolean {
	return errorCode === 'network';
}
