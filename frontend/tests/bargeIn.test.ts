import { describe, expect, it } from 'vitest';
import { classifyHeardWhileSpeaking, isBargeIn, isEcho, wordsOf } from '#lib/bargeIn';

const SAID = ['The meeting is at three in the afternoon', 'Would you like me to remind you later'];

describe('wordsOf', () => {
	it('keeps only lowercase tokens longer than 2 chars', () => {
		expect(wordsOf("I am OK at 3PM, don't be late!")).toEqual(['3pm', "don't", 'late']);
	});

	it('returns [] for empty / punctuation-only input', () => {
		expect(wordsOf('')).toEqual([]);
		expect(wordsOf('  !!!  ')).toEqual([]);
	});
});

describe('isEcho', () => {
	it('is true when most heard words are ours', () => {
		// The mic re-hearing the reply (speaker bleed), even mis-transcribed.
		expect(isEcho('the meeting is at three in the afternoon', SAID)).toBe(true);
	});

	it('needs at least 2 meaningful words (short noise is not echo)', () => {
		expect(isEcho('meeting', SAID)).toBe(false);
		expect(isEcho('a b c', SAID)).toBe(false);
	});

	it('is false for a genuinely new utterance', () => {
		expect(isEcho('what is the weather forecast for tomorrow morning', SAID)).toBe(false);
	});
});

describe('isBargeIn', () => {
	it('is true for 3+ new words mostly not ours', () => {
		expect(isBargeIn('stop talking and check my calendar instead', SAID)).toBe(true);
	});

	it('disagrees with echo on our own words', () => {
		expect(isBargeIn('the meeting is at three in the afternoon tomorrow', SAID)).toBe(false);
	});

	it('ignores 2-word noise (Whisper invents short phrases from silence)', () => {
		expect(isBargeIn('sorry sorry', SAID)).toBe(false);
		expect(isBargeIn('thank you', ['thank you very much indeed'])).toBe(false);
	});
});

describe('classifyHeardWhileSpeaking', () => {
	it('echo wins over barge-in for a long repeat of our own words', () => {
		expect(classifyHeardWhileSpeaking('the meeting is at three in the afternoon', SAID)).toBe(
			'echo'
		);
	});

	it('classifies a real interruption as barge-in', () => {
		expect(classifyHeardWhileSpeaking('wait never mind cancel that reminder please', SAID)).toBe(
			'barge-in'
		);
	});

	it('classifies unrelated short audio as other', () => {
		expect(classifyHeardWhileSpeaking('hmm', SAID)).toBe('other');
		expect(classifyHeardWhileSpeaking('', SAID)).toBe('other');
	});
});
