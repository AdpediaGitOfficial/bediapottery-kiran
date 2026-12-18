"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateGiftVoucher = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const pdf_lib_1 = require("pdf-lib");
const fontkit_1 = __importDefault(require("@pdf-lib/fontkit"));
const voucherMessageText_1 = require("./voucherMessageText");
// ─── helpers ──────────────────────────────────────────────────────────────────
// Visual coordinates use origin = BOTTOM-LEFT of the displayed page.
// These helpers convert visual → native PDF space for any page rotation.
function visToPdf(vx, vy, angle, pw, ph) {
    switch (angle) {
        case 90:
            return { x: ph - vy, y: vx };
        case 180:
            return { x: pw - vx, y: ph - vy };
        case 270:
            return { x: vy, y: pw - vx };
        default:
            return { x: vx, y: vy };
    }
}
function placeText(page, text, vx, vy, opts, angle, pw, ph) {
    const { x, y } = visToPdf(vx, vy, angle, pw, ph);
    const rotate = (0, pdf_lib_1.degrees)((360 - angle) % 360);
    page.drawText(text, { x, y, rotate, ...opts });
}
// Same limit as the message box on the gift card page.
const VOUCHER_MESSAGE_MAX_LENGTH = 250;
/**
 * Turns what the buyer typed into the text printed on the voucher.
 *
 * The request passes through an HTML sanitiser, which writes "<" as "&lt;" and
 * ">" as "&gt;"; those are turned back so "I <3 you" prints as typed. Anything
 * left over is trimmed, so a message of only spaces or line breaks counts as no
 * message at all. An empty string means "no message".
 */
function normalizeVoucherMessage(raw) {
    if (typeof raw !== 'string')
        return '';
    return (raw
        // Real tags that survived the sanitiser (<b>, <br>) are not part of a message.
        .replace(/<\/?[a-z][^>]*>/gi, '')
        // "&amp;" last, so an escaped "&amp;lt;" prints as the literal "&lt;".
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&amp;/g, '&')
        // The template font has no emoji, which would print as empty boxes.
        .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
        // Invisible characters would make a blank message look like a real one.
        .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, VOUCHER_MESSAGE_MAX_LENGTH)
        .trim());
}
// Word-wrap a block of text to fit within maxWidth (in pts).
// Respects explicit \n line breaks, then wraps each segment by word. A single
// word wider than the card (a long run with no spaces) is broken across lines
// instead of running past the border.
function wrapText(text, font, fontSize, maxWidth) {
    const result = [];
    const fits = (value) => font.widthOfTextAtSize(value, fontSize) <= maxWidth;
    for (const paragraph of text.split('\n')) {
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        if (!words.length) {
            result.push('');
            continue;
        }
        let line = '';
        for (let word of words) {
            let candidate = line ? `${line} ${word}` : word;
            if (!fits(candidate) && line) {
                result.push(line);
                line = '';
                candidate = word;
            }
            // Break what is still too wide, one character at a time.
            while (!fits(candidate) && Array.from(candidate).length > 1) {
                const chars = Array.from(candidate);
                let cut = chars.length - 1;
                while (cut > 1 && !fits(chars.slice(0, cut).join(''))) {
                    cut -= 1;
                }
                result.push(chars.slice(0, cut).join(''));
                candidate = chars.slice(cut).join('');
            }
            line = candidate;
        }
        if (line)
            result.push(line);
    }
    return result;
}
/**
 * Where a voucher file (template or font) is read from. A copy in `uploads/` wins,
 * so a design swapped in on the server is used as it is; otherwise the copy that
 * ships with the code in `assets/voucher/` is used, so a fresh checkout works
 * without anything being copied by hand.
 */
function voucherAssetPath(uploadsRelative, bundledRelative) {
    const uploaded = path_1.default.join(process.cwd(), 'uploads', uploadsRelative);
    if (fs_1.default.existsSync(uploaded))
        return uploaded;
    return path_1.default.join(process.cwd(), 'assets/voucher', bundledRelative);
}
/**
 * The same pages in a new document that holds only what those pages use. Falls
 * back to the original document, so a voucher is never lost over a tidy-up.
 */
async function withoutUnusedObjects(pdfDoc) {
    try {
        // pdf-lib's removePage leaves its list of pages out of date, so the pages are
        // read back from the saved file, which has the page tree as it really is.
        const current = await pdf_lib_1.PDFDocument.load(await pdfDoc.save());
        const clean = await pdf_lib_1.PDFDocument.create();
        const pages = await clean.copyPages(current, current.getPageIndices());
        pages.forEach((page) => clean.addPage(page));
        return clean;
    }
    catch (error) {
        console.warn(`Voucher PDF could not be trimmed (${error.message}); it is saved as it is.`);
        return pdfDoc;
    }
}
/**
 * Removes the empty message card when there is no message, saves the PDF and
 * reports what was made. Shared by both template layouts.
 */
async function finishVoucher(pdfDoc, hasMessage) {
    // No message: remove the empty message card (page 1). Done last, after the
    // other pages have been written, so none of their positions shift.
    if (!hasMessage) {
        pdfDoc.removePage(0);
    }
    // pdf-lib keeps the artwork of a removed page inside the saved file, which
    // made every voucher several MB larger (and big orders too large to email).
    // Copying the pages that are left into a fresh document leaves that behind.
    pdfDoc = await withoutUnusedObjects(pdfDoc);
    const pdfBytes = await pdfDoc.save();
    const fileName = `voucher-${Date.now()}.pdf`;
    const outputDir = path_1.default.join(process.cwd(), 'uploads/vouchers');
    // A new server has no vouchers folder yet.
    fs_1.default.mkdirSync(outputDir, { recursive: true });
    const outputPath = path_1.default.join(outputDir, fileName);
    fs_1.default.writeFileSync(outputPath, pdfBytes);
    return { fileName, outputPath, hasMessage, pageCount: pdfDoc.getPageCount() };
}
// ─── the message page ─────────────────────────────────────────────────────────
// The first page of a voucher carries the buyer's message. Its artwork ships as
// its own one-page file, assets/voucher/gift-message-page.pdf (a copy in
// uploads/templates/ wins), and is put in front of the template's other pages. So
// the message page can be redesigned without touching the rest, and it works with
// either template size. The message is centred, in black, in the free area of the
// box under the ribbon. If the artwork file is missing, the template's own first
// page is used and the message is centred in its card instead.
const MESSAGE_PAGE = { width: 419.52756, height: 297.6378 }; // the artwork's page, in pt
const MESSAGE_AREA = {
    centerFromTop: 148, // the box under the ribbon spans about 108–188 pt from the top
    maxWidth: 300,
    maxHeight: 80,
    size: 10.2,
};
const MESSAGE_LINE_PITCH = 1.65; // line spacing, as a multiple of the font size
const MESSAGE_MIN_SIZE = 6.5;
/**
 * The fonts for the message: Poppins for English (Alata if Poppins is missing) and
 * Noto Sans Arabic for Arabic. `canDraw(font, char)` tells whether a font has a
 * character, so one neither font has is left out instead of printed as a box.
 */
async function embedMessageFonts(pdfDoc) {
    const read = (name) => {
        const file = voucherAssetPath(`fonts/${name}`, `fonts/${name}`);
        return fs_1.default.existsSync(file) ? new Uint8Array(fs_1.default.readFileSync(file)) : null;
    };
    const latinBytes = read('Poppins-Regular.ttf') || read('Alata-Regular.ttf');
    const latin = await pdfDoc.embedFont(latinBytes, { subset: true });
    const arabicBytes = read('NotoSansArabic-Regular.ttf');
    if (!arabicBytes) {
        console.warn('NotoSansArabic-Regular.ttf not found in uploads/fonts or assets/voucher/fonts; Arabic text cannot be printed on the voucher.');
    }
    const arabic = arabicBytes ? await pdfDoc.embedFont(arabicBytes, { subset: true }) : null;
    const characters = {
        latin: new Set(latin.getCharacterSet()),
        arabic: new Set(arabic ? arabic.getCharacterSet() : []),
    };
    return {
        fonts: { latin, arabic: arabic || latin },
        canDraw: (font, char) => characters[font].has(char.codePointAt(0)),
    };
}
/**
 * Breaks the message into lines that fit `maxWidth` and, if it is too tall for
 * `maxHeight`, makes the text smaller (down to MESSAGE_MIN_SIZE). A message of many
 * short lines that is still too tall is run together as one paragraph, which always
 * fits (250 characters at most). Each line remembers which way its paragraph reads.
 */
function layoutMessage(message, { fonts, canDraw }, { maxWidth, maxHeight, size: startSize }) {
    const attempt = (text) => {
        const paragraphs = text.split('\n').map((paragraph) => ({
            paragraph,
            rtl: (0, voucherMessageText_1.paragraphIsRtl)(paragraph),
        }));
        let size = startSize;
        for (;;) {
            const lines = [];
            for (const { paragraph, rtl } of paragraphs) {
                const measure = {
                    widthOfTextAtSize: (value, fontSize) => (0, voucherMessageText_1.lineWidth)((0, voucherMessageText_1.toRuns)(value, rtl, canDraw), fonts, fontSize),
                };
                for (const line of wrapText(paragraph, measure, size, maxWidth)) {
                    lines.push({ text: line, rtl });
                }
            }
            const pitch = size * MESSAGE_LINE_PITCH;
            const height = (lines.length - 1) * pitch + size;
            if (height <= maxHeight || size <= MESSAGE_MIN_SIZE) {
                return { size, pitch, lines, height };
            }
            size -= 0.25;
        }
    };
    let layout = attempt(message);
    if (layout.height > maxHeight) {
        layout = attempt(message.replace(/\s*\n\s*/g, ' '));
    }
    return layout;
}
/** Draws the laid-out lines, each centred on `centerX`, the block centred on `centerY`. */
function drawMessageLines(page, layout, { fonts, canDraw, centerX, centerY, scale }) {
    const size = layout.size * scale;
    const pitch = layout.pitch * scale;
    const color = (0, pdf_lib_1.rgb)(0, 0, 0);
    // The middle of the block sits on centerY (the centre of a line is about a third of its size above its baseline).
    let baseline = centerY + ((layout.lines.length - 1) * pitch) / 2 - size * 0.33;
    for (const line of layout.lines) {
        const runs = (0, voucherMessageText_1.visualRuns)((0, voucherMessageText_1.toRuns)(line.text, line.rtl, canDraw), line.rtl);
        const widths = runs.map((run) => fonts[run.font].widthOfTextAtSize(run.draw, size));
        let x = centerX - widths.reduce((sum, width) => sum + width, 0) / 2;
        runs.forEach((run, index) => {
            page.drawText(run.draw, { x, y: baseline, size, font: fonts[run.font], color });
            x += widths[index];
        });
        baseline -= pitch;
    }
}
/**
 * Makes the voucher's first page: the message page artwork with the message
 * centred on it. `fallbackArea` says where to centre the message on the
 * template's own first page when the artwork file is missing.
 */
async function addMessagePage(pdfDoc, message, fallbackArea) {
    const first = pdfDoc.getPage(0);
    const { width: pageWidth, height: pageHeight } = first.getSize();
    const text = await embedMessageFonts(pdfDoc);
    const artworkFile = voucherAssetPath('templates/gift-message-page.pdf', 'gift-message-page.pdf');
    // A missing or unreadable artwork file must never stop a voucher being made.
    let artwork = null;
    if (!fs_1.default.existsSync(artworkFile)) {
        console.warn('gift-message-page.pdf not found in uploads/templates or assets/voucher; the message is printed on the template\'s own first page.');
    }
    else {
        try {
            [artwork] = await pdfDoc.embedPdf(new Uint8Array(fs_1.default.readFileSync(artworkFile)));
        }
        catch (error) {
            console.warn(`gift-message-page.pdf could not be used (${error.message}); the message is printed on the template's own first page.`);
        }
    }
    if (!artwork) {
        drawMessageLines(first, layoutMessage(message, text, fallbackArea), {
            ...text,
            centerX: pageWidth / 2,
            centerY: fallbackArea.centerY,
            scale: 1,
        });
        return;
    }
    // The artwork is drawn to fill the page whatever the template's size.
    const scale = pageWidth / MESSAGE_PAGE.width;
    const drawnHeight = MESSAGE_PAGE.height * scale;
    const offsetY = (pageHeight - drawnHeight) / 2;
    const page = pdfDoc.insertPage(0, [pageWidth, pageHeight]);
    page.drawPage(artwork, { x: 0, y: offsetY, width: pageWidth, height: drawnHeight });
    pdfDoc.removePage(1); // the template's own, empty first page
    drawMessageLines(page, layoutMessage(message, text, MESSAGE_AREA), {
        ...text,
        centerX: pageWidth / 2,
        centerY: offsetY + (MESSAGE_PAGE.height - MESSAGE_AREA.centerFromTop) * scale,
        scale,
    });
}
// ─── compact template (419 × 298 pt) ──────────────────────────────────────────
// The newer voucher artwork is the same three pages at about half the size,
// with the clay type, guests, validity and code laid out in a box on page 2.
// Coordinates are PDF pts from the bottom-left corner, measured from the artwork.
const COMPACT_TEMPLATE_MAX_WIDTH = 600; // the older template is 874 pt wide
// The "Booking Link:" card on page 3, in pts from the bottom-left, measured on the artwork.
const LABEL_RIGHT_EDGE = 106.8; // where the bold label ends
const LINK_GAP = 6; // space between the label and the link
const LABEL_BASELINE = 52.1; // the label's text line
const CARD_INNER_RIGHT = 377.5; // the card's right border is at 389
const BRAND_BROWN = (0, pdf_lib_1.rgb)(72 / 255, 50 / 255, 42 / 255); // #483229
const BRAND_GREEN = (0, pdf_lib_1.rgb)(13 / 255, 70 / 255, 61 / 255); // #0d463d
/**
 * Where a page's visible area starts. The newer template's visible area begins
 * 8.25 pt above the file's own bottom edge, and the positions below were measured
 * on what is visible, so each one is shifted by this before drawing.
 */
const originOf = (page) => {
    const box = page.getMediaBox();
    return { x: box.x, y: box.y };
};
/** Poppins is the template's text font; Alata (always present) is the fallback. */
async function embedCompactFonts(pdfDoc) {
    const read = (name) => {
        const file = voucherAssetPath(`fonts/${name}`, `fonts/${name}`);
        return fs_1.default.existsSync(file) ? new Uint8Array(fs_1.default.readFileSync(file)) : null;
    };
    const regular = read('Poppins-Regular.ttf');
    const bold = read('Poppins-Bold.ttf');
    if (regular && bold) {
        return {
            font: await pdfDoc.embedFont(regular, { subset: true }),
            fontBold: await pdfDoc.embedFont(bold, { subset: true }),
        };
    }
    console.warn('Poppins fonts not found in uploads/fonts or assets/voucher/fonts; the voucher text uses Alata instead.');
    const alata = await pdfDoc.embedFont(new Uint8Array(fs_1.default.readFileSync(voucherAssetPath('fonts/Alata-Regular.ttf', 'fonts/Alata-Regular.ttf'))), { subset: true });
    return { font: alata, fontBold: alata };
}
/** Draws one line of text, shrunk (not below minSize) until it fits maxWidth. */
function drawFittedLine(page, text, { font, x, y, size, minSize, maxWidth, color }) {
    let fontSize = size;
    while (fontSize > minSize && font.widthOfTextAtSize(text, fontSize) > maxWidth) {
        fontSize -= 0.25;
    }
    page.drawText(text, { x, y, size: fontSize, font, color });
    return { size: fontSize, width: font.widthOfTextAtSize(text, fontSize) };
}
// ─── the booking link ─────────────────────────────────────────────────────────
// The link printed after "Booking Link:" must stay inside its card however long
// it is. It is kept on one line, made smaller until it fits; only when that would
// get too small is it broken onto a second or third line.
/**
 * Breaks a link (it has no spaces) into lines no wider than `maxWidth`. It is cut
 * after "/", "?", "&", "=", "-", "_" or "." where that is close to the edge, and
 * anywhere when it is not.
 */
function breakLink(text, font, size, maxWidth) {
    const fits = (value) => font.widthOfTextAtSize(value, size) <= maxWidth;
    const lines = [];
    let rest = Array.from(String(text));
    while (rest.length) {
        // The longest start of what is left that fits (a binary search: the width only grows).
        let low = 1;
        let high = rest.length;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (fits(rest.slice(0, middle).join(''))) {
                low = middle;
            }
            else {
                high = middle - 1;
            }
        }
        let cut = low;
        if (cut < rest.length) {
            for (let i = cut; i > Math.floor((cut * 2) / 3); i -= 1) {
                if (/[/?&=\-_.]/.test(rest[i - 1])) {
                    cut = i;
                    break;
                }
            }
        }
        lines.push(rest.slice(0, cut).join(''));
        rest = rest.slice(cut);
    }
    return lines;
}
/**
 * Chooses how the link is printed: one line at the largest size from `startSize`
 * down to `singleLineMin` that fits; if none does, several lines (at most
 * `maxLines`) at the largest size down to `hardMin` that fits. If even that does
 * not fit (an unrealistically long link), the last line ends with "..." — the
 * click target still opens the full link.
 */
function fitLink(text, font, { maxWidth, startSize, singleLineMin, hardMin, maxLines }) {
    for (let size = startSize; size >= singleLineMin; size -= 0.25) {
        if (font.widthOfTextAtSize(text, size) <= maxWidth)
            return { size, lines: [text] };
    }
    for (let size = singleLineMin; size >= hardMin; size -= 0.25) {
        const lines = breakLink(text, font, size, maxWidth);
        if (lines.length <= maxLines)
            return { size, lines };
    }
    const lines = breakLink(text, font, hardMin, maxWidth).slice(0, maxLines);
    let last = lines[lines.length - 1];
    while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, hardMin) > maxWidth) {
        last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}...`;
    return { size: hardMin, lines };
}
/** Adds a clickable area over a rectangle of the page. */
function addLinkAnnotation(pdfDoc, page, rect, url) {
    const linkAnnotation = pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect,
        Border: [0, 0, 0],
        A: { Type: 'Action', S: 'URI', URI: pdf_lib_1.PDFString.of(url) },
    });
    const annotRef = pdfDoc.context.register(linkAnnotation);
    if (page.node.get(pdf_lib_1.PDFName.of('Annots'))) {
        page.node.lookup(pdf_lib_1.PDFName.of('Annots'), pdf_lib_1.PDFArray).push(annotRef);
    }
    else {
        page.node.set(pdf_lib_1.PDFName.of('Annots'), pdfDoc.context.obj([annotRef]));
    }
}
/**
 * Prints the link and makes it clickable. One line sits on `baseline`; several
 * lines are centred around it, so the block stays level with the label.
 */
function drawBookingLink(pdfDoc, page, url, { font, color, x, baseline, maxWidth, startSize, singleLineMin, hardMin, maxLines }) {
    const { size, lines } = fitLink(url, font, { maxWidth, startSize, singleLineMin, hardMin, maxLines });
    const pitch = size * 1.3;
    lines.forEach((line, index) => {
        const y = baseline + ((lines.length - 1) / 2 - index) * pitch;
        const width = font.widthOfTextAtSize(line, size);
        page.drawText(line, { x, y, size, font, color });
        addLinkAnnotation(pdfDoc, page, [x, y - 2, x + width, y + size + 2], url);
    });
    return { size, lines };
}
/** "2 Adults' Pottery Experience" — who the voucher is for, when that is known. */
function describeIncludes(guests, audience) {
    const who = /^kid|^child/i.test(String(audience || ''))
        ? "Kids' "
        : /^adult/i.test(String(audience || ''))
            ? "Adults' "
            : '';
    return `${guests ? `${guests} ` : ''}${who}Pottery Experience`;
}
/** "16 October 2027", in UAE time, as the template's example shows it. */
function formatValidUntil(validUntil, fallback) {
    const date = validUntil ? new Date(validUntil) : null;
    if (date && !Number.isNaN(date.getTime())) {
        return date.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'Asia/Dubai',
        });
    }
    return fallback || '';
}
async function drawCompactVoucher(pdfDoc, pages, { personalMessage, guests, audience, giftValidity, validUntil, voucherCode, clayType, redeemUrl, }) {
    const [page1, page2, page3] = pages;
    const origin1 = originOf(page1);
    const origin2 = originOf(page2);
    const { font, fontBold } = await embedCompactFonts(pdfDoc);
    // ── PAGE 1 — personal message: the message page artwork, text centred ───────
    const message = normalizeVoucherMessage(personalMessage);
    const hasMessage = message.length > 0;
    if (hasMessage) {
        await addMessagePage(pdfDoc, message, {
            // Used only if the message page artwork is missing: the template's own card.
            centerY: 137 + origin1.y,
            maxWidth: 300,
            maxHeight: 150,
            size: 11,
        });
    }
    // ── PAGE 2 — the four values that follow the template's labels ──────────────
    const FIELD_RIGHT_EDGE = 380; // inside the info box (right edge ≈ 388)
    const field = (text, x, y, useBold = false) => {
        if (!text)
            return;
        drawFittedLine(page2, text, {
            font: useBold ? fontBold : font,
            x: x + origin2.x,
            y: y + origin2.y,
            size: 9.65, // the size of the template's own example values
            minSize: 6.5,
            maxWidth: FIELD_RIGHT_EDGE - x,
            color: BRAND_BROWN,
        });
    };
    field(clayType, 240.9, 71.3);
    field(describeIncludes(guests, audience), 241.6, 57.0);
    field(formatValidUntil(validUntil, giftValidity), 241.2, 42.8);
    field(voucherCode, 259.1, 28.6, true);
    // ── PAGE 3 — clickable booking link after the "Booking Link:" label ─────────
    if (redeemUrl && page3) {
        const origin3 = originOf(page3);
        // The bold "Booking Link:" label ends at 106.8 pt; the card's inner right
        // edge is 11 pt inside its border (right border at 389 pt), the same
        // space the label has on the left. Both were measured on the artwork.
        const LINK_X = LABEL_RIGHT_EDGE + LINK_GAP;
        drawBookingLink(pdfDoc, page3, redeemUrl, {
            font,
            color: BRAND_GREEN,
            x: LINK_X + origin3.x,
            baseline: LABEL_BASELINE + origin3.y,
            maxWidth: CARD_INNER_RIGHT - LINK_X,
            startSize: 9,
            singleLineMin: 6.5,
            hardMin: 4.5,
            maxLines: 3,
        });
    }
    return hasMessage;
}
// ─── main export ──────────────────────────────────────────────────────────────
const generateGiftVoucher = async ({ personalMessage, guests, giftFor, giftValidity, voucherCode, clayType, redeemUrl, audience, validUntil, }) => {
    const templatePath = voucherAssetPath('templates/gift-voucher-template.pdf', 'gift-voucher-template.pdf');
    const existingPdfBytes = new Uint8Array(fs_1.default.readFileSync(templatePath));
    const pdfDoc = await pdf_lib_1.PDFDocument.load(existingPdfBytes);
    pdfDoc.registerFontkit(fontkit_1.default);
    const pages = pdfDoc.getPages();
    // The newer, half-size template has its own layout; the older one (874 pt
    // wide) keeps the layout below, so either file works on any server.
    if (pages[0].getSize().width < COMPACT_TEMPLATE_MAX_WIDTH) {
        const compactHasMessage = await drawCompactVoucher(pdfDoc, pages, {
            personalMessage,
            guests,
            audience,
            giftValidity,
            validUntil,
            voucherCode,
            clayType,
            redeemUrl,
        });
        return finishVoucher(pdfDoc, compactHasMessage);
    }
    const page2 = pages[1];
    // Alata — the display font used by the template artwork. Alata ships only a
    // Regular weight, so it backs both the regular and "bold" text runs.
    const alataBytes = new Uint8Array(fs_1.default.readFileSync(voucherAssetPath('fonts/Alata-Regular.ttf', 'fonts/Alata-Regular.ttf')));
    const font = await pdfDoc.embedFont(alataBytes, { subset: true });
    const fontBold = font;
    const { width: pw2, height: ph2 } = page2.getSize();
    const angle2 = page2.getRotation().angle;
    // Template pages are 874 × 621 pt (no rotation).
    // All coordinates are PDF pts measured from the bottom-left corner.
    // ── PAGE 1 — personal message ───────────────────────────────────────────────
    // The message page artwork with the message centred on it. Page 1 of the
    // template is an empty message card; it is only part of the voucher when the
    // buyer wrote a message. Without one, that page is removed below and the
    // voucher starts at the "Gift Voucher" page.
    const message = normalizeVoucherMessage(personalMessage);
    const hasMessage = message.length > 0;
    if (hasMessage) {
        await addMessagePage(pdfDoc, message, {
            // Used only if the message page artwork is missing: the template's own card.
            centerY: 300,
            maxWidth: 640,
            maxHeight: 300,
            size: 18,
        });
    }
    // ── PAGE 2 — clay type, voucher code, banner ────────────────────────────────
    const VOUCHER_CENTER_X = 639; // matches the "Gift Voucher" heading centre
    // Clay type + "Pottery Experience", just below the big "Gift Voucher" heading
    // (dropped a few pts to give the heading breathing room).
    if (clayType) {
        const clayFontSize = 18;
        const clayText = `${clayType} Pottery Experience`.toUpperCase();
        const clayWidth = font.widthOfTextAtSize(clayText, clayFontSize);
        placeText(page2, clayText, VOUCHER_CENTER_X - clayWidth / 2, 338, { size: clayFontSize, font, color: (0, pdf_lib_1.rgb)(0.27, 0.18, 0.12) }, angle2, pw2, ph2);
    }
    // The template artwork draws the code strip in black, so it is repainted in
    // the brand brown (#48322a). Strip geometry in the template: 282×26 pt at
    // (489, 302), overdrawn by 0.5 pt on each side to hide antialiased edges.
    page2.drawRectangle({
        x: 485,
        y: 302,
        width: 290,
        height: 28,
        //  width: 283,
        // height: 27,
        color: (0, pdf_lib_1.rgb)(72 / 255, 50 / 255, 42 / 255),
    });
    // Voucher code centred inside the strip (white text, auto-shrunk to fit).
    if (voucherCode) {
        const BLACK_BOX_WIDTH = 290;
        const codeText = `CODE: ${voucherCode}`;
        let codeFontSize = 18;
        while (codeFontSize > 9 &&
            fontBold.widthOfTextAtSize(codeText, codeFontSize) > BLACK_BOX_WIDTH) {
            codeFontSize -= 1;
        }
        const codeWidth = fontBold.widthOfTextAtSize(codeText, codeFontSize);
        placeText(page2, codeText, VOUCHER_CENTER_X - codeWidth / 2, 310, { size: codeFontSize, font: fontBold, color: (0, pdf_lib_1.rgb)(1, 1, 1) }, angle2, pw2, ph2);
    }
    // ── PAGE 2 — bottom banner: redemption package + validity note ──────────────
    const bannerFontSize = 19;
    const bannerColor = (0, pdf_lib_1.rgb)(0.17, 0.17, 0.17);
    // e.g. "This voucher can be redeemed for 1 Adult's Pottery Wheel Workshop"
    {
        const audience = giftFor ? `${giftFor.charAt(0).toUpperCase()}${giftFor.slice(1)}'s ` : '';
        const packageLine = `This voucher can be redeemed for ${guests ? `${guests} ` : ''}${audience}Pottery Wheel Workshop`;
        const pkgWidth = font.widthOfTextAtSize(packageLine, bannerFontSize);
        placeText(page2, packageLine, (pw2 - pkgWidth) / 2, 108, { size: bannerFontSize, font, color: bannerColor }, angle2, pw2, ph2);
    }
    if (giftValidity) {
        const dateLine = `Note: This voucher is valid only until ${giftValidity}`;
        const dateWidth = font.widthOfTextAtSize(dateLine, bannerFontSize);
        placeText(page2, dateLine, (pw2 - dateWidth) / 2, 
        // 86,
        79, { size: bannerFontSize, font, color: bannerColor }, angle2, pw2, ph2);
    }
    // ── PAGE 3 — clickable booking/redeem link on the "How to redeem" page ──────
    if (redeemUrl && pages.length > 2) {
        const page3 = pages[2];
        // The older template: the "Booking Link:" label is part of its artwork, and the
        // link follows it. The positions below were worked out from a real voucher
        // (the label ends near 258 pt; the card's right border is near 756 pt), with
        // a safety margin on the right, so the link stays inside the card.
        const LEGACY_LINK_X = 266;
        const LEGACY_CARD_INNER_RIGHT = 736;
        // The page-3 artwork moved down ~17pt when the template's origin offset
        // was corrected, so the link follows it to keep the same visual spot.
        const LEGACY_LINK_Y = 101;
        drawBookingLink(pdfDoc, page3, redeemUrl, {
            font,
            // Brand green (#0d463d), matching the logo.
            color: (0, pdf_lib_1.rgb)(13 / 255, 70 / 255, 61 / 255),
            x: LEGACY_LINK_X,
            baseline: LEGACY_LINK_Y,
            maxWidth: LEGACY_CARD_INNER_RIGHT - LEGACY_LINK_X,
            startSize: 18,
            singleLineMin: 9,
            hardMin: 6,
            maxLines: 3,
        });
    }
    return finishVoucher(pdfDoc, hasMessage);
};
exports.generateGiftVoucher = generateGiftVoucher;
exports.normalizeVoucherMessage = normalizeVoucherMessage;
exports.wrapText = wrapText;
exports.VOUCHER_MESSAGE_MAX_LENGTH = VOUCHER_MESSAGE_MAX_LENGTH;
exports.describeIncludes = describeIncludes;
exports.formatValidUntil = formatValidUntil;
exports.fitLink = fitLink;
exports.breakLink = breakLink;
