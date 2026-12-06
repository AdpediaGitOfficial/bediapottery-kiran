"use strict";
const fs = require('fs');
const path = require('path');
const { buildBookingSearchClause, escapeRegex, MAX_SEARCH_LENGTH, MAX_WORDS } = require('./bookingSearch');

/** Tiny stand-in for MongoDB: runs the {$and/$or/field:{$regex}} fragment against a plain object. */
const get = (doc, key) => key.split('.').reduce((v, k) => (v == null ? v : v[k]), doc);
const matches = (doc, node) => {
    if (node.$and) return node.$and.every((n) => matches(doc, n));
    if (node.$or) return node.$or.some((n) => matches(doc, n));
    return Object.entries(node).every(([key, cond]) => {
        const value = get(doc, key);
        return typeof value === 'string' && new RegExp(cond.$regex, (cond.$options || '').replace(/[^imsu]/g, '')).test(value);
    });
};
const find = (docs, search) => {
    const clause = buildBookingSearchClause(search);
    return clause ? docs.filter((d) => matches(d, clause)) : docs;
};

const docs = [
    { bookingNumber: 'WB-1733450000000-123', customer: { firstName: 'Adpedia', lastName: 'Films', email: 'hello@adpedia.example', phone: '+971 50 123 4567' } },
    { bookingNumber: 'WB-1733450000001-456', customer: { firstName: 'Mariam', lastName: 'Al Suwaidi', email: 'mariam@example.com', phone: '0559876543' } },
    { bookingNumber: 'WB-1733450000002-789', customer: { firstName: 'Mary Ann', lastName: 'Films', email: 'maryann@example.com', phone: '+44 7700 900123' } },
];
const numbers = (search) => find(docs, search).map((d) => d.bookingNumber.slice(-3));

describe('buildBookingSearchClause', () => {
    test.each([undefined, null, '', '   ', '\n\t'])('no search for %p', (v) => {
        expect(buildBookingSearchClause(v)).toBeNull();
        expect(find(docs, v)).toHaveLength(3);
    });

    test('full name finds the booking (the reported bug)', () => {
        expect(numbers('Adpedia Films')).toEqual(['123']);
        expect(numbers('Films Adpedia')).toEqual(['123']);
        expect(numbers('adpedia FILMS')).toEqual(['123']);
    });
    test('one word still works on first name, last name, email, number', () => {
        expect(numbers('Adpedia')).toEqual(['123']);
        expect(numbers('films')).toEqual(['123', '789']);
        expect(numbers('mariam@example.com')).toEqual(['456']);
        expect(numbers('1733450000001')).toEqual(['456']);
        expect(numbers('WB-1733450000002-789')).toEqual(['789']);
    });
    test('every word must match, so extra words narrow the result', () => {
        expect(numbers('Films Mary')).toEqual(['789']);
        expect(numbers('Adpedia Suwaidi')).toEqual([]);
    });
    test('multi-word last names and extra spaces', () => {
        expect(numbers('Mariam Al Suwaidi')).toEqual(['456']);
        expect(numbers('  Adpedia    Films  ')).toEqual(['123']);
    });
    test('email parts', () => {
        expect(numbers('adpedia.example')).toEqual(['123']);
        expect(numbers('Films hello@')).toEqual(['123']);
    });

    describe('phones', () => {
        test('ignores spaces, dashes, the plus and the leading zero', () => {
            expect(numbers('+971501234567')).toEqual(['123']);
            expect(numbers('0501234567')).toEqual(['123']);
            expect(numbers('050-123-4567')).toEqual(['123']);
            expect(numbers('971 50 123')).toEqual(['123']);
            expect(numbers('559876543')).toEqual(['456']);
            expect(numbers('+44 7700 900123')).toEqual(['789']);
        });
        test('a short number is not treated as a phone (no accidental matches)', () => {
            expect(numbers('1234')).toEqual([]);
        });
    });

    describe('special characters are plain text, never a pattern', () => {
        test.each(['+971', '(', ')', '[', '*', '?', '.*', '\\', '$', '^', '|', 'a{2', '(?=x)', '+', '++'])('%p does not throw and does not match everything', (s) => {
            const clause = buildBookingSearchClause(s);
            expect(() => find(docs, s)).not.toThrow();
            expect(clause.$and[0].$or[0].bookingNumber.$regex).toBe(escapeRegex(s.split(/\s+/)[0]));
            expect(find(docs, s).length).toBeLessThan(3);
        });
        test('a dot is a dot, not "any character"', () => {
            expect(numbers('Adpe.ia')).toEqual([]);
        });
        test('every generated regex is valid', () => {
            const clause = buildBookingSearchClause('+971 (50) 123-4567 a.b* [x] c|d');
            for (const group of clause.$and) for (const opt of group.$or) for (const c of Object.values(opt)) expect(() => new RegExp(c.$regex)).not.toThrow();
        });
    });

    describe('limits', () => {
        test('long input is cut', () => {
            const clause = buildBookingSearchClause('a'.repeat(5000));
            expect(clause.$and[0].$or[0].bookingNumber.$regex.length).toBe(MAX_SEARCH_LENGTH);
        });
        test('only the first words are used', () => {
            expect(buildBookingSearchClause(Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ')).$and).toHaveLength(MAX_WORDS);
        });
        test('non-string input does not throw', () => {
            expect(() => buildBookingSearchClause(12345)).not.toThrow();
            expect(() => buildBookingSearchClause(['a', 'b'])).not.toThrow();
            expect(() => buildBookingSearchClause({ $gt: '' })).not.toThrow();
        });
    });
});

describe('workshopRepo uses the shared search', () => {
    const src = fs.readFileSync(path.join(__dirname, '../workshop/repos/workshopRepo.js'), 'utf8');
    test('no raw "search as a pattern" left in the booking queries', () => {
        expect(src).not.toMatch(/\{\s*bookingNumber:\s*\{\s*\$regex:\s*filters\.search/);
        expect(src.match(/buildBookingSearchClause\)\(filters\.search\)/g)).toHaveLength(2);
    });
});
