import { describe, expect, it } from 'vitest';
import { WAKE_PHRASE, containsWakePhrase, stripWakePhrase } from '#lib/wakeWord';

describe('stripWakePhrase', () => {
	it('strips a leading wake phrase and returns the prompt', () => {
		expect(stripWakePhrase('Hey Globe, what time is it?')).toBe('what time is it');
		expect(stripWakePhrase('hey globe turn on the lights')).toBe('turn on the lights');
	});

	it('returns empty string when only the wake phrase was said', () => {
		expect(stripWakePhrase('Hey Globe')).toBe('');
		expect(stripWakePhrase('  hey globe!  ')).toBe('');
	});

	it('is punctuation- and case-tolerant', () => {
		expect(stripWakePhrase('HEY GLOBE — summarise my day.')).toBe('summarise my day');
	});

	it('recognises common recogniser aliases', () => {
		expect(stripWakePhrase('Okay Globe, play some music')).toBe('play some music');
		expect(containsWakePhrase('ok globe')).toBe(true);
	});

	it('strips a trailing wake phrase on a short utterance', () => {
		expect(stripWakePhrase('what is the weather hey globe')).toBe('what is the weather');
	});

	it('returns null when there is no wake phrase', () => {
		expect(stripWakePhrase('what time is it')).toBeNull();
		expect(stripWakePhrase('globe')).toBeNull();
		expect(stripWakePhrase('')).toBeNull();
	});

	it('does not wake on a wake word buried mid-sentence', () => {
		expect(stripWakePhrase('tell the globe story about hey globe')).toBeNull();
	});

	it('honours a custom wake phrase', () => {
		expect(stripWakePhrase('Computer, lights please', 'computer')).toBe('lights please');
		expect(stripWakePhrase('Hey Globe, lights please', 'computer')).toBe('lights please');
	});

	it('exposes the default phrase', () => {
		expect(WAKE_PHRASE).toBe('hey globe');
	});
});

describe('containsWakePhrase', () => {
	it('mirrors stripWakePhrase presence', () => {
		expect(containsWakePhrase('hey globe')).toBe(true);
		expect(containsWakePhrase('hello there')).toBe(false);
	});
});
