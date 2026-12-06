"use strict";
/**
 * The message layout for the gift voucher. Fake fonts are used (every
 * character is 1 wide), so no file or PDF is involved.
 */
const { classOf, paragraphIsRtl, toRuns, lineWidth, visualRuns, mirrorFor } = require("./voucherMessageText");

const LATIN = /^[ -~’—]$/;
const ARABIC = /^[ -~؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿،؟٫٬]$/;
const both = (font, char) => (font === 'arabic' ? ARABIC : LATIN).test(char);
const latinOnly = (font, char) => font === 'latin' && LATIN.test(char);
const fakeFonts = { latin: { widthOfTextAtSize: (t, s) => Array.from(t).length * s }, arabic: { widthOfTextAtSize: (t, s) => Array.from(t).length * s * 2 } };

const AR_HELLO = 'مرحبا';
const AR_DAY = 'يوم';
const show = (line, rtl, canDraw = both) => visualRuns(toRuns(line, rtl, canDraw), rtl).map((r) => r.draw);

describe('classOf', () => {
    it.each([
        ['a', 'L'], ['é', 'L'], ['م', 'R'], ['ﻡ', 'R'],
        ['5', 'N'], ['٥', 'N'], ['۵', 'N'],
        [' ', 'W'], ['!', 'W'], ['(', 'W'], ['،', 'R'],
    ])('%s is %s', (char, kind) => expect(classOf(char)).toBe(kind));
});

describe('paragraphIsRtl', () => {
    it.each([
        ['English', false], [AR_HELLO, true], ['"' + AR_HELLO, true],
        ['3 ' + AR_HELLO, true], ['Hello ' + AR_HELLO, false], ['', false], ['123', false], [undefined, false],
    ])('%j -> %s', (text, expected) => expect(paragraphIsRtl(text)).toBe(expected));
});

describe('toRuns', () => {
    it('keeps plain English as one run', () => {
        expect(toRuns('Happy Birthday!', false, both)).toEqual([{ text: 'Happy Birthday!', rtl: false, font: 'latin', digits: false }]);
    });
    it('keeps a plain Arabic line as one right-to-left run in the Arabic font', () => {
        expect(toRuns(`${AR_HELLO} ${AR_DAY}!`, true, both)).toEqual([{ text: `${AR_HELLO} ${AR_DAY}!`, rtl: true, font: 'arabic', digits: false }]);
    });
    it('splits English out of an Arabic line', () => {
        const runs = toRuns(`${AR_HELLO} Nyra ${AR_DAY}`, true, both);
        expect(runs.map((r) => [r.text.trim(), r.rtl, r.font])).toEqual([[AR_HELLO, true, 'arabic'], ['Nyra', false, 'latin'], [AR_DAY, true, 'arabic']]);
    });
    it('splits Arabic out of an English line', () => {
        const runs = toRuns(`Hi ${AR_HELLO} bye`, false, both);
        expect(runs.map((r) => [r.text.trim(), r.rtl])).toEqual([['Hi', false], [AR_HELLO, true], ['bye', false]]);
    });
    it('mirrors brackets inside right-to-left text', () => {
        expect(mirrorFor('(')).toBe(')');
        expect(mirrorFor('a')).toBe('a');
        const runs = toRuns(`${AR_HELLO} (${AR_DAY})`, true, both);
        expect(runs).toHaveLength(1);
        expect(runs[0].text).toBe(`${AR_HELLO} )${AR_DAY}(`);
    });
    it('leaves brackets alone in English', () => {
        expect(toRuns('a (b)', false, both)[0].text).toBe('a (b)');
    });
    it('marks digits, and puts a number after Arabic on the Arabic side', () => {
        const runs = toRuns(`${AR_HELLO} 2026`, false, both);
        expect(runs.find((r) => r.digits)).toMatchObject({ text: '2026', rtl: true });
        const english = toRuns('Year 2026', false, both);
        expect(english.every((r) => !r.rtl)).toBe(true);
    });
    it('Arabic-Indic digits are always on the Arabic side', () => {
        expect(toRuns('Enjoy ٣ hours', false, both).find((r) => r.digits).rtl).toBe(true);
    });
    it('drops a character no font has, instead of drawing an empty box', () => {
        expect(toRuns('a中b', false, both).map((r) => r.text).join('')).toBe('ab');
    });
    it('uses the other font for a character the first has not', () => {
        const onlyArabicHasDash = (font, char) => (char === '–' ? font === 'arabic' : both(font, char));
        expect(toRuns('a–b', false, onlyArabicHasDash).map((r) => [r.text, r.font])).toEqual([['a', 'latin'], ['–', 'arabic'], ['b', 'latin']]);
    });
    it('handles an empty line', () => expect(toRuns('', false, both)).toEqual([]));
});

describe('visualRuns — the order the runs are drawn, left to right', () => {
    it('English stays in order', () => expect(show('one two', false)).toEqual(['one two']));
    it('puts the first Arabic phrase of an Arabic line at the right', () => {
        expect(show(`${AR_HELLO} Nyra ${AR_DAY}`, true).map((t) => t.trim())).toEqual([AR_DAY, 'Nyra', AR_HELLO]);
    });
    it('keeps an English line with Arabic in the middle in order around it', () => {
        expect(show(`Hi ${AR_HELLO} bye`, false).map((t) => t.trim())).toEqual(['Hi', AR_HELLO, 'bye']);
    });
    it('shows a number after Arabic at the right of that Arabic, in an English line', () => {
        const drawn = show(`go ٣ ${AR_DAY}`, false).map((t) => t.trim());
        expect(drawn.indexOf(AR_DAY)).toBeLessThan(drawn.indexOf('٣'));
    });
    it('shows a number inside Arabic with its digits in reading order', () => {
        // The PDF library reverses Arabic-script text, so Arabic digits are handed over reversed.
        expect(show('١٢٣', true)).toEqual(['٣٢١']);
        expect(show(`${AR_HELLO} 123`, true).map((t) => t.trim())).toEqual(['123', AR_HELLO]);
    });
});

describe('lineWidth', () => {
    it('adds up the widths of each run in its own font', () => {
        const runs = toRuns(`ab ${AR_HELLO}`, false, both);
        expect(lineWidth(runs, fakeFonts, 10)).toBe(runs.reduce((s, r) => s + Array.from(r.text).length * 10 * (r.font === 'arabic' ? 2 : 1), 0));
    });
    it('is zero for no runs', () => expect(lineWidth([], fakeFonts, 10)).toBe(0));
});

describe('a font that only has English', () => {
    it('leaves Arabic out rather than breaking', () => {
        expect(show(`Hi ${AR_HELLO}`, false, latinOnly).join('').trim()).toBe('Hi');
    });
});
