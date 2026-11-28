"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.htmlToText = void 0;
/**
 * Turns one of our email templates into a readable plain-text version.
 *
 * Mail filters compare the plain-text part with the HTML part; a one-line text
 * next to a long HTML email looks like bulk mail, so the text part should carry
 * the same details the customer sees (rows become "Label: value").
 */
const ENTITIES = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&ndash;': '-',
    '&mdash;': '-',
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&ldquo;': '"',
    '&rdquo;': '"',
    '&middot;': '·',
    '&bull;': '•',
};
const decodeEntities = (value) => value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&[a-z]+;/gi, (entity) => ENTITIES[entity.toLowerCase()] ?? entity);
const htmlToText = (html) => {
    if (typeof html !== 'string' || !html.trim())
        return '';
    let text = html
        // Things that are never visible text.
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<head[\s\S]*?<\/head>/gi, '')
        .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
        // Hidden preview text some clients show next to the subject.
        .replace(/<(div|span|p)[^>]*display\s*:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
        // Links: keep the address so the text version is still usable.
        .replace(/<a\s[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
        const inner = label.replace(/<[^>]+>/g, '').trim();
        if (!inner)
            return '';
        // A very long address (a maps link) only makes the text unreadable.
        if (!/^https?:\/\//i.test(href) || inner === href || href.length > 120)
            return inner;
        return `${inner} (${href})`;
    })
        // Two cells in a row read as "Label: value".
        .replace(/<\/td>\s*<td/gi, '</td>: <td')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<\/(p|div|tr|table|h[1-6]|li|ul|ol)>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    text = decodeEntities(text);
    const lines = text
        .split('\n')
        .map((line) => line
        .replace(/[ \t ]+/g, ' ')
        .replace(/^\s*:\s*/, '') // value without a label
        .replace(/\s*:\s*$/, '') // label without a value
        .replace(/:\s*:/g, ':') // label that already ended in ':'
        .trim())
        .filter((line, index, all) => line || (index > 0 && all[index - 1]));
    // "Label: value" lines read better together than with a gap between each.
    const isRow = (line) => /^[^:\n]{1,40}: \S/.test(line || '');
    const tight = lines.filter((line, index) => line || !(isRow(lines[index - 1]) && isRow(lines[index + 1])));
    return tight
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};
exports.htmlToText = htmlToText;
