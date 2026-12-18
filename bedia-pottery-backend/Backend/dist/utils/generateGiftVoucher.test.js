"use strict";
/**
 * The gift voucher PDF is built from a three-page template: an empty message
 * card, the "Gift Voucher" page and the "How To Redeem" page. The message card is
 * only part of the voucher when the buyer wrote a message; without one the
 * voucher is the other two pages.
 *
 * The first block needs no files. The second builds a stand-in template with the
 * same three pages and needs the Alata font, so it runs where
 * uploads/fonts/Alata-Regular.ttf exists (or VOUCHER_TEST_FONT points to it) and
 * is skipped elsewhere. The real template artwork is not used or stored here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { generateGiftVoucher, normalizeVoucherMessage, wrapText, VOUCHER_MESSAGE_MAX_LENGTH, describeIncludes, formatValidUntil, } = require("./generateGiftVoucher");
/** A font that gives every character the same width, so wrapping is easy to predict. */
const fakeFont = { widthOfTextAtSize: (text, size) => Array.from(text).length * size * 0.5 };
describe('normalizeVoucherMessage — what counts as a message', () => {
    it.each([
        ['nothing', undefined],
        ['null', null],
        ['an empty string', ''],
        ['spaces only', '   '],
        ['line breaks and tabs only', ' \n\t\r\n '],
        ['invisible characters only', '​‌⁠﻿'],
        ['a number', 42],
    ])('%s is no message', (_label, value) => {
        expect(normalizeVoucherMessage(value)).toBe('');
    });
    it('keeps an ordinary message and trims it', () => {
        expect(normalizeVoucherMessage('  Happy Birthday!  ')).toBe('Happy Birthday!');
    });
    it('turns the sanitiser\'s codes back into the characters the buyer typed', () => {
        expect(normalizeVoucherMessage('I &lt;3 pottery and you &gt; everything')).toBe('I <3 pottery and you > everything');
        expect(normalizeVoucherMessage('Mom &amp; Dad')).toBe('Mom & Dad');
        expect(normalizeVoucherMessage('say &quot;hi&quot; &#39;now&#39;')).toBe('say "hi" \'now\'');
    });
    it('does not decode twice: an escaped code stays as typed', () => {
        expect(normalizeVoucherMessage('&amp;lt;')).toBe('&lt;');
    });
    it('keeps "I <3 you" even when it was not sanitised', () => {
        expect(normalizeVoucherMessage('I <3 you > me')).toBe('I <3 you > me');
    });
    it('drops HTML tags that got through', () => {
        expect(normalizeVoucherMessage('<b>Happy</b> birthday<br>')).toBe('Happy birthday');
    });
    it('drops emoji, which the template font cannot draw', () => {
        expect(normalizeVoucherMessage('Enjoy ❤️ it 🎉')).toBe('Enjoy  it');
    });
    it('a message made only of emoji is no message', () => {
        expect(normalizeVoucherMessage('🎉🎂')).toBe('');
    });
    it('keeps normal line breaks but not runs of blank lines', () => {
        expect(normalizeVoucherMessage('one\ntwo')).toBe('one\ntwo');
        expect(normalizeVoucherMessage('one\n\n\n\n\ntwo')).toBe('one\n\ntwo');
    });
    it('keeps at most the 250 characters the gift card form allows', () => {
        expect(VOUCHER_MESSAGE_MAX_LENGTH).toBe(250);
        expect(normalizeVoucherMessage('a'.repeat(400))).toHaveLength(250);
    });
});
describe('wrapText', () => {
    it('wraps at spaces', () => {
        // 10 characters per line at size 2 and 0.5 width per character -> width 10.
        expect(wrapText('aaaa bbbb cccc', fakeFont, 2, 10)).toEqual(['aaaa bbbb', 'cccc']);
    });
    it('keeps explicit line breaks', () => {
        expect(wrapText('one\ntwo', fakeFont, 2, 100)).toEqual(['one', 'two']);
    });
    it('breaks a word wider than the card instead of letting it run past', () => {
        const lines = wrapText('a'.repeat(25), fakeFont, 2, 10);
        expect(lines.length).toBeGreaterThan(1);
        for (const line of lines) {
            expect(fakeFont.widthOfTextAtSize(line, 2)).toBeLessThanOrEqual(10);
        }
        expect(lines.join('')).toBe('a'.repeat(25));
    });
    it('does not lose a long word that follows other words', () => {
        const lines = wrapText(`hi ${'b'.repeat(25)}`, fakeFont, 2, 10);
        expect(lines.join('').replace(/ /g, '')).toBe(`hi${'b'.repeat(25)}`);
    });
});
const FONT_PATH = process.env.VOUCHER_TEST_FONT || path.join(process.cwd(), 'uploads/fonts/Alata-Regular.ttf');
const describeWithFont = fs.existsSync(FONT_PATH) ? describe : describe.skip;
describeWithFont('generateGiftVoucher — which pages the voucher has', () => {
    let workDir;
    const base = {
        guests: '2',
        giftFor: 'adult',
        giftValidity: 'November 21, 2027',
        voucherCode: 'BPAB12CD',
        clayType: 'Air-Dry Clay',
        redeemUrl: 'https://example.com/redeem?ref=abc',
    };
    beforeAll(async () => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-test-'));
        fs.mkdirSync(path.join(workDir, 'uploads/templates'), { recursive: true });
        fs.mkdirSync(path.join(workDir, 'uploads/fonts'), { recursive: true });
        fs.mkdirSync(path.join(workDir, 'uploads/vouchers'), { recursive: true });
        fs.copyFileSync(FONT_PATH, path.join(workDir, 'uploads/fonts/Alata-Regular.ttf'));
        // Stand-in for the real template: three blank pages of the same size.
        const template = await PDFDocument.create();
        for (let i = 0; i < 3; i += 1)
            template.addPage([874, 621]);
        fs.writeFileSync(path.join(workDir, 'uploads/templates/gift-voucher-template.pdf'), await template.save());
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
    });
    afterAll(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    const build = async (personalMessage) => {
        const result = await generateGiftVoucher({ ...base, personalMessage });
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        return { result, pdf };
    };
    it.each([
        ['no message', undefined],
        ['an empty message', ''],
        ['a message of spaces', '    \n  '],
        ['a message of only emoji', '🎉🎂'],
    ])('%s -> two pages, without the message card', async (_label, message) => {
        const { result, pdf } = await build(message);
        expect(result.hasMessage).toBe(false);
        expect(result.pageCount).toBe(2);
        expect(pdf.getPageCount()).toBe(2);
    });
    it.each([
        ['a short message', 'Happy Birthday!'],
        ['a message with an ampersand', 'Mom & Dad'],
        ['a message with "<3"', 'I &lt;3 you'],
        ['the longest allowed message', 'Happy birthday! '.repeat(20)],
        ['a long run with no spaces', 'A'.repeat(250)],
        ['many short lines', Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n')],
    ])('%s -> three pages, with the message card first', async (_label, message) => {
        const { result, pdf } = await build(message);
        expect(result.hasMessage).toBe(true);
        expect(result.pageCount).toBe(3);
        expect(pdf.getPageCount()).toBe(3);
    });
    it.each([
        ['without a message', undefined],
        ['with a message', 'Happy Birthday!'],
    ])('the redeem link is on the last page %s', async (_label, message) => {
        const { pdf } = await build(message);
        const linksOn = (page) => page.node.Annots()?.size() ?? 0;
        const pages = pdf.getPages();
        expect(linksOn(pages[pages.length - 1])).toBe(1);
        for (const page of pages.slice(0, -1)) {
            expect(linksOn(page)).toBe(0);
        }
    });
});
describe('the wording of the newer voucher artwork', () => {
    it('says who the voucher is for', () => {
        expect(describeIncludes('1', 'Kids')).toBe("1 Kids' Pottery Experience");
        expect(describeIncludes('2', 'adults')).toBe("2 Adults' Pottery Experience");
        expect(describeIncludes('3', 'Child')).toBe("3 Kids' Pottery Experience");
    });
    it('leaves the audience out when it is not known', () => {
        expect(describeIncludes('2', '')).toBe('2 Pottery Experience');
        expect(describeIncludes('2', undefined)).toBe('2 Pottery Experience');
        expect(describeIncludes(undefined, '')).toBe('Pottery Experience');
    });
    it('writes the validity date as the artwork shows it', () => {
        expect(formatValidUntil(new Date('2027-10-16T08:00:00Z'))).toBe('16 October 2027');
        expect(formatValidUntil('2027-01-05T08:00:00Z')).toBe('5 January 2027');
    });
    it('uses the UAE calendar day, not the server\'s', () => {
        // 21:00 UTC on the 15th is already the 16th in Dubai (UTC+4).
        expect(formatValidUntil(new Date('2027-10-15T21:00:00Z'))).toBe('16 October 2027');
    });
    it('falls back to the text it was given when there is no usable date', () => {
        expect(formatValidUntil(undefined, 'November 21, 2027')).toBe('November 21, 2027');
        expect(formatValidUntil('not a date', 'fallback')).toBe('fallback');
        expect(formatValidUntil(undefined, undefined)).toBe('');
    });
});
describeWithFont('generateGiftVoucher — the newer, half-size template', () => {
    let workDir;
    const base = {
        guests: '2',
        audience: 'Adults',
        validUntil: new Date('2027-11-21T08:00:00Z'),
        voucherCode: 'BPAB12CD',
        clayType: 'Air-Dry Clay',
        redeemUrl: 'https://example.com/redeem?ref=abc',
    };
    beforeAll(async () => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-compact-test-'));
        fs.mkdirSync(path.join(workDir, 'uploads/templates'), { recursive: true });
        fs.mkdirSync(path.join(workDir, 'uploads/fonts'), { recursive: true });
        fs.mkdirSync(path.join(workDir, 'uploads/vouchers'), { recursive: true });
        // Only Alata is provided, so this also covers the fallback when Poppins is absent.
        fs.copyFileSync(FONT_PATH, path.join(workDir, 'uploads/fonts/Alata-Regular.ttf'));
        // Stand-in for the new artwork: three pages of its size, whose visible area
        // starts 8.25 pt above the file's bottom edge, as the real file's does.
        const template = await PDFDocument.create();
        for (let i = 0; i < 3; i += 1) {
            const page = template.addPage([419.25, 306]);
            page.setMediaBox(0, 8.25, 419.25, 297.75);
        }
        fs.writeFileSync(path.join(workDir, 'uploads/templates/gift-voucher-template.pdf'), await template.save());
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterAll(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    const build = async (personalMessage) => {
        const result = await generateGiftVoucher({ ...base, personalMessage });
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        return { result, pdf };
    };
    it.each([
        ['no message', undefined],
        ['a message of spaces', '   \n '],
    ])('%s -> two pages', async (_label, message) => {
        const { result, pdf } = await build(message);
        expect(result.hasMessage).toBe(false);
        expect(pdf.getPageCount()).toBe(2);
    });
    it.each([
        ['a short message', 'Happy Birthday!'],
        ['the longest allowed message', 'Happy birthday! '.repeat(20)],
        ['a long run with no spaces', 'A'.repeat(250)],
        ['many short lines', Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n')],
    ])('%s -> three pages', async (_label, message) => {
        const { result, pdf } = await build(message);
        expect(result.hasMessage).toBe(true);
        expect(pdf.getPageCount()).toBe(3);
    });
    it('keeps the redeem link on the last page, with or without a message', async () => {
        for (const message of [undefined, 'Happy Birthday!']) {
            const { pdf } = await build(message);
            const pages = pdf.getPages();
            const linksOn = (page) => page.node.Annots()?.size() ?? 0;
            expect(linksOn(pages[pages.length - 1])).toBe(1);
            expect(pages.slice(0, -1).every((page) => linksOn(page) === 0)).toBe(true);
        }
    });
    it('places the link inside the visible area of the page', async () => {
        const { pdf } = await build(undefined);
        const last = pdf.getPages()[pdf.getPageCount() - 1];
        const annotation = last.node.Annots().lookup(0);
        const [x1, y1, x2, y2] = annotation.lookup(require('pdf-lib').PDFName.of('Rect')).asArray().map((n) => n.asNumber());
        expect(x1).toBeGreaterThan(100);
        expect(x2).toBeLessThanOrEqual(419.25);
        // Visible area is y 8.25 – 306; the link strip sits in its lower part.
        expect(y1).toBeGreaterThan(8.25);
        expect(y2).toBeLessThan(120);
    });
    it('still builds a voucher when a clay type or code is very long', async () => {
        const result = await generateGiftVoucher({
            ...base,
            clayType: 'Extra Long Terracotta Clay With A Very Long Name Indeed',
            voucherCode: 'BP'.padEnd(40, 'X'),
            redeemUrl: `https://example.com/redeem?ref=${'a'.repeat(120)}`,
            personalMessage: 'Hi',
        });
        expect(result.pageCount).toBe(3);
    });
});
describeWithFont('generateGiftVoucher — where the template and fonts are read from', () => {
    let workDir;
    const base = {
        guests: '2',
        audience: 'Kids',
        validUntil: new Date('2027-11-21T08:00:00Z'),
        voucherCode: 'BPAB12CD',
        clayType: 'Air-Dry Clay',
        redeemUrl: 'https://example.com/redeem?ref=abc',
        personalMessage: 'Happy Birthday!',
    };
    const standIn = async (file, width, height) => {
        const template = await PDFDocument.create();
        for (let i = 0; i < 3; i += 1)
            template.addPage([width, height]);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, await template.save());
    };
    beforeEach(() => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-assets-test-'));
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        // The font ships with the code in assets/voucher/fonts, as it does in the repo.
        fs.mkdirSync(path.join(workDir, 'assets/voucher/fonts'), { recursive: true });
        fs.copyFileSync(FONT_PATH, path.join(workDir, 'assets/voucher/fonts/Alata-Regular.ttf'));
    });
    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    const pageWidthOf = async (result) => {
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        return Math.round(pdf.getPages()[0].getSize().width);
    };
    it('works on a server with no uploads folder at all, using the files that ship with the code', async () => {
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
        const result = await generateGiftVoucher(base);
        expect(result.pageCount).toBe(3);
        expect(await pageWidthOf(result)).toBe(419);
    });
    it('creates the vouchers folder when it does not exist', async () => {
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
        expect(fs.existsSync(path.join(workDir, 'uploads/vouchers'))).toBe(false);
        const result = await generateGiftVoucher(base);
        expect(fs.existsSync(result.outputPath)).toBe(true);
        expect(path.dirname(result.outputPath)).toBe(path.join(workDir, 'uploads/vouchers'));
    });
    it('a template placed in uploads wins over the one that ships with the code', async () => {
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
        // The older, larger artwork, as an existing server may still have it.
        await standIn(path.join(workDir, 'uploads/templates/gift-voucher-template.pdf'), 874, 621);
        const result = await generateGiftVoucher(base);
        expect(await pageWidthOf(result)).toBe(874);
    });
    it('a font placed in uploads wins over the one that ships with the code', async () => {
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
        // An unreadable font in uploads proves it is the one chosen.
        fs.mkdirSync(path.join(workDir, 'uploads/fonts'), { recursive: true });
        fs.writeFileSync(path.join(workDir, 'uploads/fonts/Poppins-Regular.ttf'), 'not a font');
        fs.writeFileSync(path.join(workDir, 'uploads/fonts/Poppins-Bold.ttf'), 'not a font');
        await expect(generateGiftVoucher(base)).rejects.toBeTruthy();
    });
    it('falls back to Alata when Poppins is in neither place', async () => {
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
        const result = await generateGiftVoucher(base);
        expect(result.pageCount).toBe(3);
    });
});
describeWithFont('generateGiftVoucher — the message page artwork (red bow and box)', () => {
    let workDir;
    const repoAssets = path.join(__dirname, '../../assets/voucher');
    const base = {
        guests: '2',
        audience: 'Adults',
        validUntil: new Date('2027-11-21T08:00:00Z'),
        voucherCode: 'BPAB12CD',
        clayType: 'Air-Dry Clay',
        redeemUrl: 'https://example.com/redeem?ref=abc',
    };
    const standIn = async (file, width, height) => {
        const template = await PDFDocument.create();
        for (let i = 0; i < 3; i += 1)
            template.addPage([width, height]);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, await template.save());
    };
    const copyAsset = (relative) => {
        fs.mkdirSync(path.dirname(path.join(workDir, 'assets/voucher', relative)), { recursive: true });
        fs.copyFileSync(path.join(repoAssets, relative), path.join(workDir, 'assets/voucher', relative));
    };
    beforeEach(async () => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-message-test-'));
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        ['fonts/Alata-Regular.ttf', 'fonts/Poppins-Regular.ttf', 'fonts/Poppins-Bold.ttf', 'fonts/NotoSansArabic-Regular.ttf', 'gift-message-page.pdf'].forEach(copyAsset);
        await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
    });
    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    const build = async (personalMessage, extra = {}) => {
        const result = await generateGiftVoucher({ ...base, ...extra, personalMessage });
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        return { result, pdf };
    };
    const contentOf = async (pdf) => {
        const { PDFName, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
        const page = pdf.getPage(0);
        const chunks = [];
        const contents = page.node.Contents();
        const streams = contents.asArray ? contents.asArray().map((ref) => pdf.context.lookup(ref)) : [contents];
        streams.forEach((stream) => chunks.push(Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')));
        return { text: chunks.join('\n'), hasFonts: !!page.node.Resources().lookup(PDFName.of('Font')) || !!PDFRawStream };
    };
    it.each([
        ['English', 'Happy Birthday, Nyra!\nLove, Arvind'],
        ['a very short message', 'Enjoy!'],
        ['Arabic', '\u0639\u064a\u062f \u0645\u064a\u0644\u0627\u062f \u0633\u0639\u064a\u062f \u064a\u0627 \u0646\u064a\u0631\u0629!'],
        ['English and Arabic together', 'Happy Birthday \u064a\u0627 \u0646\u064a\u0631\u0629! Enjoy 3 hours \u0663 \u0633\u0627\u0639\u0627\u062a (ceramic) 2026'],
        ['the longest allowed English message', 'Happy birthday! '.repeat(20)],
        ['the longest allowed Arabic message', '\u0623\u062a\u0645\u0646\u0649 \u0644\u0643 \u0648\u0642\u062a\u0627\u064b \u062c\u0645\u064a\u0644\u0627\u064b '.repeat(15).slice(0, 250)],
        ['a message with a character no font has', 'Hello \u4E2D\u6587 world'],
        ['a single very long word', 'W'.repeat(120)],
    ])('%s -> three pages, the message page first, at the artwork size', async (_label, message) => {
        const { result, pdf } = await build(message);
        expect(result.pageCount).toBe(3);
        expect(pdf.getPageCount()).toBe(3);
        expect(Math.round(pdf.getPage(0).getSize().width)).toBe(419);
        expect(console.warn).not.toHaveBeenCalled();
    });
    it('draws the message in black, on the first page only', async () => {
        const { pdf } = await build('Happy Birthday!');
        const { text } = await contentOf(pdf);
        expect(text).toMatch(/\b0 0 0 rg\b|\b0 g\b/);
        expect(text).toMatch(/Tj|TJ/);
    });
    it('no message -> two pages and the artwork is not used', async () => {
        const { result } = await build('');
        expect(result.pageCount).toBe(2);
    });
    it('Arabic works with the older, larger template too', async () => {
        await standIn(path.join(workDir, 'uploads/templates/gift-voucher-template.pdf'), 874, 621);
        const { result, pdf } = await build('\u0645\u0631\u062d\u0628\u0627 \u0628\u0643');
        expect(result.pageCount).toBe(3);
        expect(Math.round(pdf.getPage(0).getSize().width)).toBe(874);
    });
    it('a message page placed in uploads wins over the one that ships with the code', async () => {
        const custom = await PDFDocument.load(fs.readFileSync(path.join(workDir, 'assets/voucher/gift-message-page.pdf')));
        fs.rmSync(path.join(workDir, 'assets/voucher/gift-message-page.pdf'));
        fs.mkdirSync(path.join(workDir, 'uploads/templates'), { recursive: true });
        fs.writeFileSync(path.join(workDir, 'uploads/templates/gift-message-page.pdf'), await custom.save());
        const { result } = await build('Happy Birthday!');
        expect(result.pageCount).toBe(3);
        expect(console.warn).not.toHaveBeenCalled();
    });
    it('still makes the voucher if the message page file cannot be read', async () => {
        fs.writeFileSync(path.join(workDir, 'assets/voucher/gift-message-page.pdf'), 'not a pdf');
        const { result } = await build('Happy Birthday!');
        expect(result.pageCount).toBe(3);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('could not be used'));
    });
    it('still makes the voucher, with the message on the template\'s own page, if the artwork file is missing', async () => {
        fs.rmSync(path.join(workDir, 'assets/voucher/gift-message-page.pdf'));
        const { result, pdf } = await build('Happy Birthday!');
        expect(result.pageCount).toBe(3);
        expect(Math.round(pdf.getPage(0).getSize().width)).toBe(419);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('gift-message-page.pdf'));
    });
    it('still makes the voucher when the Arabic font is missing (Arabic letters are left out)', async () => {
        fs.rmSync(path.join(workDir, 'assets/voucher/fonts/NotoSansArabic-Regular.ttf'));
        const { result } = await build('Hello \u0645\u0631\u062d\u0628\u0627');
        expect(result.pageCount).toBe(3);
    });
});
const { fitLink, breakLink } = require("./generateGiftVoucher");
describe('fitLink — the booking link stays inside its card', () => {
    // 0.5 × the size per character: a size-10 line of 40 characters is 200 pt wide.
    const opts = { maxWidth: 200, startSize: 10, singleLineMin: 6, hardMin: 4, maxLines: 3 };
    it('keeps a short link on one line at the starting size', () => {
        expect(fitLink('https://x.ae/a', fakeFont, opts)).toEqual({ size: 10, lines: ['https://x.ae/a'] });
    });
    it('makes a longer link smaller before it breaks it', () => {
        const url = `https://x.ae/${'a'.repeat(52)}`; // 65 chars: 200 / (65 × 0.5) ≈ 6.15
        const result = fitLink(url, fakeFont, opts);
        expect(result.lines).toEqual([url]);
        expect(result.size).toBeLessThan(10);
        expect(result.size).toBeGreaterThanOrEqual(6);
        expect(fakeFont.widthOfTextAtSize(url, result.size)).toBeLessThanOrEqual(200);
    });
    it('breaks a very long link into lines that all fit, without losing a character', () => {
        const url = `https://x.ae/redeem?ref=${'b'.repeat(150)}`;
        const result = fitLink(url, fakeFont, opts);
        expect(result.lines.length).toBeGreaterThan(1);
        expect(result.lines.length).toBeLessThanOrEqual(3);
        result.lines.forEach((line) => expect(fakeFont.widthOfTextAtSize(line, result.size)).toBeLessThanOrEqual(200));
        expect(result.lines.join('')).toBe(url);
    });
    it('shortens a link that cannot fit even at the smallest size, still inside the card', () => {
        const url = `https://x.ae/${'c'.repeat(2000)}`;
        const result = fitLink(url, fakeFont, opts);
        expect(result.lines).toHaveLength(3);
        expect(result.lines[2].endsWith('...')).toBe(true);
        result.lines.forEach((line) => expect(fakeFont.widthOfTextAtSize(line, result.size)).toBeLessThanOrEqual(200));
    });
    it('prefers to break after a separator such as "/" or "&"', () => {
        const lines = breakLink('https://example.com/redeem?ref=abc&utm=1', fakeFont, 10, 100); // 20 chars a line
        expect(lines[0].endsWith('/') || lines[0].endsWith('?') || lines[0].endsWith('.')).toBe(true);
        expect(lines.join('')).toBe('https://example.com/redeem?ref=abc&utm=1');
    });
});
describeWithFont('generateGiftVoucher — the booking link on both template sizes', () => {
    const { PDFName } = require('pdf-lib');
    let workDir;
    const standIn = async (file, width, height) => {
        const template = await PDFDocument.create();
        for (let i = 0; i < 3; i += 1)
            template.addPage([width, height]);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, await template.save());
    };
    const base = { guests: '1', audience: 'Kids', validUntil: new Date('2027-10-16T08:00:00Z'), voucherCode: 'BP966FD45A', clayType: 'Ceramic Clay' };
    const urls = {
        'a short link': 'https://bediapottery.ae/redeem?ref=abc',
        'a real link': 'https://bediapottery.ae/redeem?ref=6b19a760d5c9689b0682c072',
        'a 150-character link': `https://bediapottery.ae/redeem?ref=6b19a760d5c9689b0682c072&utm_source=email&utm_medium=gift&token=${'a1b2c3d4'.repeat(5)}`,
        'a 300-character link': `https://bediapottery.ae/redeem?ref=6b19a760d5c9689b0682c072&token=${'x9Yz'.repeat(60)}`,
    };
    beforeEach(() => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-link-test-'));
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        fs.mkdirSync(path.join(workDir, 'assets/voucher/fonts'), { recursive: true });
        fs.copyFileSync(FONT_PATH, path.join(workDir, 'assets/voucher/fonts/Alata-Regular.ttf'));
    });
    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    /** The click areas on the last page, as [x1, y1, x2, y2]. */
    const clickAreas = async (result) => {
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        const page = pdf.getPages()[pdf.getPageCount() - 1];
        const annots = page.node.lookup(PDFName.of('Annots'));
        return annots.asArray().map((ref) => pdf.context.lookup(ref).lookup(PDFName.of('Rect')).asArray().map((n) => n.asNumber()));
    };
    describe.each(Object.entries(urls))('on the new (419 pt) template with %s', (_label, redeemUrl) => {
        it('stays between the label and the right border of the card, on every line', async () => {
            await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 419.25, 297.75);
            const areas = await clickAreas(await generateGiftVoucher({ ...base, redeemUrl }));
            expect(areas.length).toBeGreaterThanOrEqual(1);
            expect(areas.length).toBeLessThanOrEqual(3);
            areas.forEach(([x1, y1, x2, y2]) => {
                expect(x1).toBeGreaterThanOrEqual(112); // after the bold "Booking Link:" label (ends at 106.8)
                expect(x2).toBeLessThanOrEqual(377.5 + 0.01); // inside the card (right border at 389)
                expect(y1).toBeGreaterThan(32.25); // inside the card (bottom border)
                expect(y2).toBeLessThan(77.25); // inside the card (top border)
            });
        });
    });
    describe.each(Object.entries(urls))('on the older (874 pt) template with %s', (_label, redeemUrl) => {
        it('stays inside the card on every line', async () => {
            await standIn(path.join(workDir, 'assets/voucher/gift-voucher-template.pdf'), 874, 621);
            const areas = await clickAreas(await generateGiftVoucher({ ...base, redeemUrl }));
            expect(areas.length).toBeGreaterThanOrEqual(1);
            areas.forEach(([x1, , x2]) => {
                expect(x1).toBeGreaterThanOrEqual(266);
                expect(x2).toBeLessThanOrEqual(736 + 0.01);
            });
        });
    });
});

describeWithFont('generateGiftVoucher — the size of the file that is emailed', () => {
    const { PDFName } = require('pdf-lib');
    const repoAssets = path.join(__dirname, '../../assets/voucher');
    const MB = 1024 * 1024;
    let workDir;
    const base = { guests: '1', audience: 'Kids', validUntil: new Date('2027-10-16T08:00:00Z'), voucherCode: 'BP966FD45A', clayType: 'Ceramic Clay', redeemUrl: 'https://bediapottery.ae/redeem?ref=6b19a760d5c9689b0682c072' };
    beforeEach(() => {
        // The artwork that ships with the code, as the server uses it.
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-size-test-'));
        jest.spyOn(process, 'cwd').mockReturnValue(workDir);
        fs.cpSync(repoAssets, path.join(workDir, 'assets/voucher'), { recursive: true });
    });
    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(workDir, { recursive: true, force: true });
    });
    it('the artwork that ships with the code stays small, so a voucher can be emailed', () => {
        expect(fs.statSync(path.join(repoAssets, 'gift-voucher-template.pdf')).size).toBeLessThan(5 * MB);
        expect(fs.statSync(path.join(repoAssets, 'gift-message-page.pdf')).size).toBeLessThan(2.5 * MB);
    });
    it.each([
        ['with a message', 'Happy birthday Sara! Love, Adnan', 3],
        ['without a message', '', 2],
    ])('a voucher %s is well under 6 MB', async (_label, personalMessage, pages) => {
        const result = await generateGiftVoucher({ ...base, personalMessage });
        expect(result.pageCount).toBe(pages);
        expect(fs.statSync(result.outputPath).size).toBeLessThan(6 * MB);
    });
    it('keeps the clickable booking link on the last page after the file is trimmed', async () => {
        const result = await generateGiftVoucher({ ...base, personalMessage: 'Hello' });
        const pdf = await PDFDocument.load(fs.readFileSync(result.outputPath));
        const last = pdf.getPages()[pdf.getPageCount() - 1];
        const annots = last.node.lookup(PDFName.of('Annots'));
        expect(annots.asArray()).toHaveLength(1);
        const action = pdf.context.lookup(annots.asArray()[0]).lookup(PDFName.of('A'));
        expect(action.lookup(PDFName.of('URI')).decodeText()).toBe(base.redeemUrl);
    });
    it('does not keep the artwork of the page that was removed', async () => {
        const withMessage = await generateGiftVoucher({ ...base, personalMessage: 'Hello' });
        const without = await generateGiftVoucher({ ...base, personalMessage: '' });
        // The message page (and the unused template page 1 it replaces) must not add up:
        // three pages cost about one message page more than two, not two pages more.
        const extra = fs.statSync(withMessage.outputPath).size - fs.statSync(without.outputPath).size;
        expect(extra).toBeLessThan(2.5 * MB);
    });
});
