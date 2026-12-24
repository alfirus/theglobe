/**
 * Wake-word detection for hands-free mode (pure, unit-testable).
 *
 * #2 (from the OpenUltron scan): push-to-talk is the only way to talk to
 * TheGlobe today. Hands-free mode listens continuously and only wakes on
 * the wake phrase ("Hey Globe"), then takes the rest of the utterance as
 * the prompt. The expensive full transcription stays gated behind the
 * wake check, exactly like the reference listener loop.
 *
 * This module is the decision layer only — no mic, no network:
 *
 *   stripWakePhrase(text) — remove a leading wake phrase, returning the
 *                           remainder prompt ('' when nothing follows)
 *   containsWakePhrase(t) — did the utterance start with the wake phrase?
 *
 * Matching is case-insensitive, punctuation-tolerant, and anchored at the
 * start of the utterance (a wake word mid-sentence addresses someone else).
 * The wake phrase is also recognised at the very end of a short utterance
 * ("… hey globe") because recognisers frequently trail it.
 *
 * Unit-tested in `tests/wakeWord.test.ts`.
 */

/** Default wake phrase. */
export const WAKE_PHRASE = 'hey globe';

/** Alternative phrasings the recogniser commonly produces for the wake phrase. */
const WAKE_ALIASES = ['hey globe', 'okay globe', 'ok globe', 'hey globes'] as const;

function normalise(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s']/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The wake phrase this detector is armed with (normalised). */
export function activeWakePhrase(custom?: string | null): string {
	const phrase = typeof custom === 'string' ? normalise(custom) : '';
	return phrase || WAKE_PHRASE;
}

/**
 * Strip a leading (or trailing, on a short utterance) wake phrase.
 * Returns the remainder prompt, or `null` when no wake phrase is present.
 * An empty remainder means "woken, but nothing said yet" — the caller
 * keeps listening for the prompt instead of sending an empty turn.
 */
export function stripWakePhrase(text: string, custom?: string | null): string | null {
	const normalised = normalise(text ?? '');
	if (!normalised) return null;

	const phrase = activeWakePhrase(custom);
	const aliases = [phrase, ...WAKE_ALIASES.filter((a) => a !== phrase)];

	for (const alias of aliases) {
		if (normalised === alias) return '';
		if (normalised.startsWith(`${alias} `)) return normalised.slice(alias.length + 1).trim();
	}
	// Trailing wake phrase is only honoured on a SHORT utterance (<= 6
	// words): "what is the weather hey globe" wakes; a longer sentence
	// merely mentioning the phrase does not.
	if (normalised.split(' ').length <= 6) {
		for (const alias of aliases) {
			if (normalised.endsWith(` ${alias}`)) {
				return normalised.slice(0, -(alias.length + 1)).trim();
			}
		}
	}
	return null;
}

/** Did this utterance wake the Globe? */
export function containsWakePhrase(text: string, custom?: string | null): boolean {
	return stripWakePhrase(text, custom) !== null;
}
