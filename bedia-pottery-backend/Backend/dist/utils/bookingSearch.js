"use strict";
/**
 * Search box for the dashboard's booking lists.
 *
 * What staff type is plain text, not a pattern. It is cleaned, split into
 * words, and EVERY word must match somewhere on the booking (booking number,
 * first name, last name, email or phone). So "Adpedia Films" finds Adpedia
 * (first name) Films (last name), in any word order.
 *
 * Pure: returns a MongoDB filter fragment (or null for "no search").
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildBookingSearchClause = exports.escapeRegex = exports.MAX_WORDS = exports.MAX_SEARCH_LENGTH = void 0;

exports.MAX_SEARCH_LENGTH = 100;
exports.MAX_WORDS = 6;
/** A word is treated as a phone number only when it looks like one and has at least this many digits. */
const MIN_PHONE_DIGITS = 5;
const PHONE_LOOKING = /^[+\d\s\-().]+$/;

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
exports.escapeRegex = escapeRegex;

/** "0501234567" / "+971 50 123 4567" -> one pattern that tolerates spaces, dashes and brackets between digits. */
const phonePattern = (word) => {
    if (!PHONE_LOOKING.test(word))
        return null;
    // 0501234567 and +971501234567 are the same line: drop the leading zeros (the local trunk prefix).
    const digits = word.replace(/\D/g, '').replace(/^0+/, '');
    if (digits.length < MIN_PHONE_DIGITS)
        return null;
    return digits.split('').join('[\\s\\-().]*');
};

const wordsOf = (search) => String(search ?? '')
    .slice(0, exports.MAX_SEARCH_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, exports.MAX_WORDS);

const buildBookingSearchClause = (search) => {
    const words = wordsOf(search);
    if (!words.length)
        return null;
    return {
        $and: words.map((word) => {
            const text = { $regex: exports.escapeRegex(word), $options: 'i' };
            const options = [
                { bookingNumber: text },
                { 'customer.firstName': text },
                { 'customer.lastName': text },
                { 'customer.email': text },
                { 'customer.phone': text },
            ];
            const phone = phonePattern(word);
            if (phone)
                options.push({ 'customer.phone': { $regex: phone } });
            return { $or: options };
        }),
    };
};
exports.buildBookingSearchClause = buildBookingSearchClause;
