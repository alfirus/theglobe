/**
 * Echo / barge-in classification for spoken replies (pure, unit-testable).
 *
 * #3 (adapted from OpenUltron's `ultron_desktop.py`): when the Globe is
 * speaking and the mic hears something, most of it is usually the Globe's
 * own voice bleeding back into the microphone (echo) — but sometimes it is
 * the user talking over the reply (barge-in). The two need opposite
 * reactions: ignore echo, stop speaking on barge-in and take the new
 * utterance as the next prompt.
 *
 * The reference implementation compares word overlap between what was heard
 * and what was spoken:
 *
 *   echo      — >= 2 meaningful words and >= 70% of them are words we just
 *               spoke (the mic heard us, not the user)
 *   barge-in  — >= 3 meaningful words and < 30% of them are ours (the user
 *               really interrupted; Whisper invents words from short noise
 *               — "I'm sorry, I'm sorry" — so two words is not enough)
 *
 * "Meaningful" = alphanumeric tokens longer than 2 characters, lower-cased.
 * The threshold logic is unchanged from the reference; only the language
 * (Python → TypeScript) moved. Unit-tested in `tests/bargeIn.test.ts`.
 */

/** Tokens shorter than this are ignored (articles, "I", "a", …). */
const MIN_WORD_LEN = 3;
/** Echo: at least this share of heard words must be ours. */
const ECHO_SHARE = 0.7;
/** Barge-in: fewer than this share may be ours. */
const BARGE_IN_SHARE = 0.3;
/** Echo needs at least this many meaningful words. */
const ECHO_MIN_WORDS = 2;
/** Barge-in needs at least this many meaningful words. */
const BARGE_IN_MIN_WORDS = 3;

/** Meaningful words of `text`: lowercase alphanumerics longer than 2 chars. */
export function wordsOf(text: string): string[] {
	if (!text) return [];
	return (text.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((w) => w.length >= MIN_WORD_LEN);
}

/** Word set of everything spoken recently (`said` = recent sentences). */
export function spokenWordSet(said: readonly string[]): Set<string> {
	const set = new Set<string>();
	for (const sentence of said) {
		for (const word of wordsOf(sentence)) set.add(word);
	}
	return set;
}

function overlapShare(heardWords: readonly string[], spoken: ReadonlySet<string>): number {
	if (heardWords.length === 0) return 0;
	let hits = 0;
	for (const word of heardWords) {
		if (spoken.has(word)) hits += 1;
	}
	return hits / heardWords.length;
}

/**
 * True when most of what was heard is words the Globe just spoke — the mic
 * heard the reply, not the user. Such audio must never be sent as a prompt.
 */
export function isEcho(heard: string, said: readonly string[]): boolean {
	const words = wordsOf(heard);
	if (words.length < ECHO_MIN_WORDS) return false;
	return overlapShare(words, spokenWordSet(said)) >= ECHO_SHARE;
}

/**
 * True when the user is talking over the Globe: 3+ meaningful words, under
 * 30% of them ours. Stop speaking at once and treat the utterance as the
 * next prompt (no wake word needed — the user is already addressing us).
 */
export function isBargeIn(heard: string, said: readonly string[]): boolean {
	const words = wordsOf(heard);
	if (words.length < BARGE_IN_MIN_WORDS) return false;
	return overlapShare(words, spokenWordSet(said)) < BARGE_IN_SHARE;
}

export type VoiceGateVerdict = 'echo' | 'barge-in' | 'other';

/**
 * One-call gate for the hands-free loop: classify a heard utterance heard
 * while speaking. Echo is checked first because a pure repeat of our own
 * words is never a barge-in, even when it is long.
 */
export function classifyHeardWhileSpeaking(
	heard: string,
	said: readonly string[]
): VoiceGateVerdict {
	if (isEcho(heard, said)) return 'echo';
	if (isBargeIn(heard, said)) return 'barge-in';
	return 'other';
}
