"use strict";
/**
 * Lays out the buyer's message for the gift voucher: English, Arabic (which is
 * written right to left), or both in one line.
 *
 * The PDF library joins Arabic letters and sets a run of Arabic right to left,
 * but it does that to a whole string at once. A line with English words or
 * numbers in it, or digits inside Arabic, would come out reversed. So a line is
 * first cut into "runs" — each run is all one direction and all one font — the
 * runs are put in their visual order, and each run is drawn on its own.
 *
 * Nothing here touches a file or a PDF, so it can be tested with fake fonts.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mirrorFor = exports.visualRuns = exports.lineWidth = exports.runWidth = exports.toRuns = exports.paragraphIsRtl = exports.classOf = void 0;

const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const ARABIC_DIGIT = /[٠-٩۰-۹]/;
const ARABIC_DIGITS_ONLY = /^[٠-٩۰-۹]+$/;
const ASCII_DIGIT = /[0-9]/;
const LETTER_OR_MARK = /[\p{L}\p{M}]/u;

/** Brackets are drawn the other way round inside right-to-left text. */
const MIRRORS = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
const mirrorFor = (char) => MIRRORS[char] || char;
exports.mirrorFor = mirrorFor;

/**
 * 'R' Arabic letters and Arabic punctuation (strongly right to left),
 * 'N' digits (always read left to right, even inside Arabic),
 * 'L' letters of any other script (left to right),
 * 'W' spaces, punctuation and symbols (they follow the text around them).
 */
const classOf = (char) => {
    if (ARABIC_DIGIT.test(char) || ASCII_DIGIT.test(char))
        return 'N';
    if (ARABIC_SCRIPT.test(char))
        return 'R';
    if (LETTER_OR_MARK.test(char))
        return 'L';
    return 'W';
};
exports.classOf = classOf;

/** A paragraph reads right to left when its first letter is Arabic. */
const paragraphIsRtl = (text) => {
    for (const char of Array.from(String(text || ''))) {
        const kind = classOf(char);
        if (kind === 'R')
            return true;
        if (kind === 'L')
            return false;
    }
    return false;
};
exports.paragraphIsRtl = paragraphIsRtl;

/**
 * Cuts one line (logical order, as typed) into runs of one direction and one font.
 *
 * `canDraw(font, char)` says whether a font ('latin' or 'arabic') has the
 * character; a character neither font has is left out rather than printed as an
 * empty box. A run is { text, rtl, font, digits }: `digits` marks a number, which is
 * placed with the text around it but always reads left to right inside.
 */
const toRuns = (line, paragraphRtl, canDraw) => {
    const chars = Array.from(String(line || ''));
    const kinds = chars.map(classOf);
    // 'R' or 'L' for letters and digits; null for neutrals, settled next.
    // A number follows the text before it: after Arabic it sits on the Arabic
    // side (and always does if it is written with Arabic digits), but its own
    // digits still read left to right (see `digits` below).
    const strong = new Array(chars.length).fill(null);
    let lastLetter = paragraphRtl ? 'R' : 'L';
    chars.forEach((char, i) => {
        if (kinds[i] === 'R') {
            strong[i] = 'R';
            lastLetter = 'R';
        }
        else if (kinds[i] === 'L') {
            strong[i] = 'L';
            lastLetter = 'L';
        }
        else if (kinds[i] === 'N') {
            strong[i] = ARABIC_DIGIT.test(char) ? 'R' : lastLetter;
        }
    });
    const direction = strong.slice();
    for (let i = 0; i < chars.length; i += 1) {
        if (direction[i] !== null)
            continue;
        let before = null;
        for (let j = i - 1; j >= 0 && before === null; j -= 1)
            before = strong[j];
        let after = null;
        for (let j = i + 1; j < chars.length && after === null; j += 1)
            after = strong[j];
        // Between two pieces of the same direction, a neutral follows them;
        // otherwise it follows the paragraph.
        direction[i] = before && before === after ? before : paragraphRtl ? 'R' : 'L';
    }
    const runs = [];
    chars.forEach((original, i) => {
        const rtl = direction[i] === 'R';
        const char = rtl && kinds[i] === 'W' ? mirrorFor(original) : original;
        let font;
        if (rtl || ARABIC_DIGIT.test(char)) {
            font = canDraw('arabic', char) ? 'arabic' : canDraw('latin', char) ? 'latin' : null;
        }
        else {
            font = canDraw('latin', char) ? 'latin' : canDraw('arabic', char) ? 'arabic' : null;
        }
        if (!font)
            return;
        const last = runs[runs.length - 1];
        const digits = kinds[i] === 'N';
        if (last && last.rtl === rtl && last.font === font && last.digits === digits)
            last.text += char;
        else
            runs.push({ text: char, rtl, font, digits });
    });
    return runs;
};
exports.toRuns = toRuns;

/** Width of one run. `fonts` maps 'latin' / 'arabic' to something with widthOfTextAtSize(text, size). */
const runWidth = (run, fonts, size) => fonts[run.font].widthOfTextAtSize(run.text, size);
exports.runWidth = runWidth;
const lineWidth = (runs, fonts, size) => runs.reduce((sum, run) => sum + runWidth(run, fonts, size), 0);
exports.lineWidth = lineWidth;

/**
 * The runs from left to right, as they are drawn, each with the text to hand to
 * the PDF library. In a right-to-left paragraph the first run is at the right.
 * The library reverses any string that is in the Arabic script, so a run of
 * Arabic digits (which must read left to right) is handed over reversed.
 */
const visualRuns = (runs, paragraphRtl) => {
    // Neighbouring runs of one direction form a group; a right-to-left group is
    // shown back to front, and in a right-to-left paragraph the groups are too.
    const groups = [];
    runs.forEach((run) => {
        const last = groups[groups.length - 1];
        if (last && last.rtl === run.rtl)
            last.runs.push(run);
        else
            groups.push({ rtl: run.rtl, runs: [run] });
    });
    const ordered = [];
    (paragraphRtl ? groups.slice().reverse() : groups).forEach((group) => {
        ordered.push(...(group.rtl ? group.runs.slice().reverse() : group.runs));
    });
    return ordered.map((run) => ({
        ...run,
        draw: ARABIC_DIGITS_ONLY.test(run.text) ? Array.from(run.text).reverse().join('') : run.text,
    }));
};
exports.visualRuns = visualRuns;
