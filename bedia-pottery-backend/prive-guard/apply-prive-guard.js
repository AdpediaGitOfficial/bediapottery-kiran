#!/usr/bin/env node
"use strict";
/**
 * One-time patch for the MAIN (Privé) app's Stripe webhook.
 *
 * It adds a short guard at the very top of the "payment succeeded" handling:
 * when the paid order was booked on the Bedia Pottery site (gift / pottery /
 * events), the Privé app does nothing with it and answers Stripe "received", so
 * the Bedia Pottery app confirms it and sends the new email. Orders booked on the
 * Privé site are not affected at all.
 *
 * Safe by design:
 *  - it only edits the one file you point it at, and writes a backup first;
 *  - it refuses (changes nothing) unless the spot it edits is found exactly once;
 *  - it checks the result with `node --check` and puts the backup back if that fails;
 *  - running it twice does nothing the second time.
 *
 * Usage:   node apply-prive-guard.js /path/to/Backend/dist/workshop/controllers/workshopController.js
 * To undo: copy the .bak-before-pottery-guard file back over the original, then restart.
 */
const fs = require('fs');
const { execFileSync } = require('child_process');

const MARKER = 'POTTERY-ORDERS-GUARD';
const ANCHOR = '// Single source of truth for the order: updateOrderPaymentStatus returns';

const GUARD_LINES = [
    `// ${MARKER}: an order booked on the Bedia Pottery site (gift / pottery / events)`,
    '// is confirmed by the Bedia Pottery app, with its own email. Leave it untouched here:',
    '// nothing is marked paid and no email is sent from this app.',
    'const potteryOrderTypes = [\'gift\', \'pottery\', \'events\'];',
    'const orderForOwnerCheck = await (0, workshopRepo_1.getOrderByIdRepo)(orderId);',
    'const ownerBookingIds = (orderForOwnerCheck?.items || [])',
    '    .map((item) => item.bookingId?._id || item.bookingId)',
    '    .filter(Boolean);',
    'const ownerBookings = ownerBookingIds.length',
    '    ? await (0, workshopRepo_1.getBookingsByIdsRepo)(ownerBookingIds)',
    '    : [];',
    'if (ownerBookings.some((b) => potteryOrderTypes.includes(b.bookingType))) {',
    '    console.log(\'POTTERY ORDER, confirmed by the Bedia Pottery app, skipping:\', orderId);',
    '    return res.json({ received: true });',
    '}',
];

/** Returns { source } with the guard added, or { error } / { already }. Pure: touches no file. */
const addGuard = (source) => {
    if (source.includes(MARKER)) return { already: true };
    const first = source.indexOf(ANCHOR);
    if (first === -1) return { error: 'The spot to edit was not found. Nothing changed.' };
    if (source.indexOf(ANCHOR, first + 1) !== -1) {
        return { error: 'The spot to edit was found more than once. Nothing changed.' };
    }
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    // Indentation of the anchor line, so the guard lines up with the code around it.
    const lineStart = source.lastIndexOf('\n', first) + 1;
    const indent = source.slice(lineStart, first);
    if (indent.trim() !== '') return { error: 'The spot to edit is not at the start of a line. Nothing changed.' };
    // The first line goes right after the indentation already in front of the anchor.
    const block = GUARD_LINES.map((line, i) => (i === 0 ? '' : indent) + line).join(eol) + eol + eol + indent;
    return { source: source.slice(0, first) + block + source.slice(first) };
};

const run = (file) => {
    if (!file) {
        console.error('Usage: node apply-prive-guard.js /path/to/workshopController.js');
        return 2;
    }
    const original = fs.readFileSync(file, 'utf8');
    const result = addGuard(original);
    if (result.already) {
        console.log('Already applied. Nothing changed.');
        return 0;
    }
    if (result.error) {
        console.error(result.error);
        return 1;
    }
    const backup = `${file}.bak-before-pottery-guard`;
    if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
    fs.writeFileSync(file, result.source);
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
        fs.copyFileSync(backup, file);
        console.error('The patched file did not pass the syntax check, so the original was put back.');
        console.error(String(error.stderr || error.message));
        return 1;
    }
    console.log('Guard added. Backup saved as:', backup);
    console.log('Now restart the Privé app (pm2 restart bediaprive-backend) and check its logs.');
    return 0;
};

module.exports = { addGuard, GUARD_LINES, MARKER, ANCHOR };

if (require.main === module) process.exit(run(process.argv[2]));
