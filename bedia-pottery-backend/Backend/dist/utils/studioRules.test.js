"use strict";
/**
 * The studio's booking rules, using the studio's own schedule:
 *   regular workshops: 10:30-12:00, 2:00-3:30, 4:00-5:30, 6:00-7:30, 8:00-9:30
 *   private events:    10:30-12:30, 1:00-3:00, 3:30-5:30, 6:00-8:00 (an event sets its own hours)
 */
Object.defineProperty(exports, "__esModule", { value: true });
const rules = require("./studioRules");
const REGULAR = {
    '10:30 AM': { startTime: '10:30 AM', endTime: '12:00 PM' },
    '2:00 PM': { startTime: '2:00 PM', endTime: '3:30 PM' },
    '4:00 PM': { startTime: '4:00 PM', endTime: '5:30 PM' },
    '6:00 PM': { startTime: '6:00 PM', endTime: '7:30 PM' },
    '8:00 PM': { startTime: '8:00 PM', endTime: '9:30 PM' },
};
const EVENT = {
    '10:30 AM': { startTime: '10:30 AM', endTime: '12:30 PM' },
    '1:00 PM': { startTime: '1:00 PM', endTime: '3:00 PM' },
    '3:30 PM': { startTime: '3:30 PM', endTime: '5:30 PM' },
    '6:00 PM': { startTime: '6:00 PM', endTime: '8:00 PM' },
};
let nextId = 1;
const booking = (type, people, slot) => ({ id: String(nextId++).padStart(24, '0'), type, people, slot });
const regular = (people, slot) => booking('pottery', people, slot);
const event = (people, slot) => booking('events', people, slot);
const check = (type, slot, guests, others) => rules.evaluateSlot({ type, slot, guests, others });
describe('regular workshops share one pool of 12', () => {
    const slot = REGULAR['8:00 PM'];
    it('an empty slot shows 12', () => {
        const result = check('pottery', slot, 1, []);
        expect(result.remaining).toBe(12);
        expect(result.available).toBe(true);
    });
    it('Kids 5, Adults 3 and Family 4 take from the same 12: 7, then 4, then full', () => {
        const kids = regular(5, slot);
        expect(check('pottery', slot, 1, [kids]).remaining).toBe(7);
        const adults = regular(3, slot);
        expect(check('normal', slot, 1, [kids, adults]).remaining).toBe(4);
        const family = regular(4, slot);
        const full = check('pottery', slot, 1, [kids, adults, family]);
        expect(full.remaining).toBe(0);
        expect(full.available).toBe(false);
    });
    it('2 booked leaves 10: up to 10 more may book, 11 may not', () => {
        const others = [regular(2, slot)];
        expect(check('pottery', slot, 10, others).available).toBe(true);
        const tooMany = check('pottery', slot, 11, others);
        expect(tooMany.available).toBe(false);
        expect(tooMany.reason).toBe('Only 10 seats remaining');
    });
    it('a booking is never locked out by one other booking (the old "one booking owns the slot")', () => {
        expect(check('pottery', slot, 3, [regular(1, slot)]).available).toBe(true);
    });
    it('a gift redemption counts like any regular booking', () => {
        expect(check('gift', slot, 4, [regular(8, slot)]).available).toBe(true);
        expect(check('gift', slot, 5, [regular(8, slot)]).available).toBe(false);
    });
    it('ignores a different capacity set on a slot: the pool is always 12', () => {
        expect(check('pottery', { ...slot, capacity: 5 }, 12, []).available).toBe(true);
    });
});
describe('private events need the time completely free', () => {
    it('a free event slot shows 25', () => {
        const result = check('events', EVENT['6:00 PM'], 12, []);
        expect(result.remaining).toBe(25);
        expect(result.capacity).toBe(25);
        expect(result.available).toBe(true);
    });
    it('more than 25 guests cannot book', () => {
        expect(check('events', EVENT['6:00 PM'], 26, []).available).toBe(false);
    });
    it('any booking at all, however small, blocks the event, and the number shown is 0', () => {
        for (const others of [[regular(1, REGULAR['6:00 PM'])], [event(20, EVENT['6:00 PM'])]]) {
            const result = check('events', EVENT['6:00 PM'], 12, others);
            expect(result.available).toBe(false);
            expect(result.remaining).toBe(0);
        }
    });
});
describe('what an event blocks, and what blocks an event', () => {
    // event slot -> regular slots it blocks (only its own time: a class may start the moment an event ends)
    const eventBlocks = {
        '10:30 AM': ['10:30 AM'],
        '1:00 PM': ['2:00 PM'],
        '3:30 PM': ['4:00 PM'],
        '6:00 PM': ['6:00 PM'], // the 8:00 PM class starts exactly when the event ends
    };
    // regular slot -> event slots it blocks
    const classBlocks = {
        '10:30 AM': ['10:30 AM'],
        '2:00 PM': ['1:00 PM'],
        '4:00 PM': ['3:30 PM'],
        '6:00 PM': ['6:00 PM'],
        '8:00 PM': [],
    };
    for (const [eventStart, blocked] of Object.entries(eventBlocks)) {
        it(`a booked ${eventStart} event blocks exactly: ${blocked.join(', ')}`, () => {
            const booked = event(14, EVENT[eventStart]);
            for (const [regularStart, slot] of Object.entries(REGULAR)) {
                const result = check('pottery', slot, 1, [booked]);
                expect(`${regularStart}:${result.available}`).toBe(`${regularStart}:${!blocked.includes(regularStart)}`);
            }
        });
    }
    for (const [regularStart, blocked] of Object.entries(classBlocks)) {
        it(`a booked ${regularStart} class blocks exactly these events: ${blocked.join(', ')}`, () => {
            const booked = regular(3, REGULAR[regularStart]);
            for (const [eventStart, slot] of Object.entries(EVENT)) {
                const result = check('events', slot, 12, [booked]);
                expect(`${eventStart}:${result.available}`).toBe(`${eventStart}:${!blocked.includes(eventStart)}`);
            }
        });
    }
    it('events follow each other exactly 30 minutes apart, but the same slot cannot be booked twice', () => {
        const starts = Object.keys(EVENT);
        for (const a of starts) {
            for (const b of starts) {
                const result = check('events', EVENT[b], 12, [event(12, EVENT[a])]);
                expect(`${a}->${b}:${result.available}`).toBe(`${a}->${b}:${a !== b}`);
            }
        }
    });
    it('a class may end exactly when an event starts: there is no gap before an event', () => {
        // 2:00-3:30 class, then the 3:30 event
        expect(check('events', EVENT['3:30 PM'], 12, [regular(4, REGULAR['2:00 PM'])]).available).toBe(true);
        // ...and a booked 3:30 event does not block the 2:00 class
        expect(check('pottery', REGULAR['2:00 PM'], 4, [event(12, EVENT['3:30 PM'])]).available).toBe(true);
    });
    it('a class may start the moment an event ends: no gap after an event', () => {
        // 3:30-5:30 event, then a class from 5:30
        const from530 = { startTime: '5:30 PM', endTime: '7:00 PM' };
        expect(check('pottery', from530, 4, [event(12, EVENT['3:30 PM'])]).available).toBe(true);
        expect(check('pottery', REGULAR['6:00 PM'], 4, [event(12, EVENT['3:30 PM'])]).available).toBe(true);
        // ...and a booked class that starts when the event ends does not block the event
        expect(check('events', EVENT['3:30 PM'], 12, [regular(4, from530)]).available).toBe(true);
    });
    it('a class starting before the event ends still blocks it (a real overlap)', () => {
        const from5 = { startTime: '5:00 PM', endTime: '6:30 PM' };
        expect(check('events', EVENT['3:30 PM'], 12, [regular(4, from5)]).available).toBe(false);
        expect(check('pottery', from5, 4, [event(12, EVENT['3:30 PM'])]).available).toBe(false);
    });
    it('a 4:00-6:00 event is bookable when the 6:00-7:30 class is booked, but not the 4:00-5:30 class', () => {
        const fourToSix = { startTime: '4:00 PM', endTime: '6:00 PM' };
        expect(check('events', fourToSix, 12, [regular(2, REGULAR['6:00 PM'])]).available).toBe(true);
        expect(check('events', fourToSix, 12, [regular(2, REGULAR['4:00 PM'])]).available).toBe(false);
    });
    it('an event blocks the classes of every workshop, so nothing is left to show', () => {
        const result = check('pottery', REGULAR['4:00 PM'], 1, [event(14, EVENT['3:30 PM'])]);
        expect(result.remaining).toBe(0);
        expect(result.available).toBe(false);
    });
});
describe('lunch break: 12:00 to 1:00 PM protects regular workshops only', () => {
    const regularAt = (start, end) => check('pottery', { startTime: start, endTime: end }, 2, []);
    const eventAt = (start, end) => check('events', { startTime: start, endTime: end }, 12, []);
    it('no regular workshop may run in it', () => {
        expect(regularAt('12:00 PM', '1:30 PM').available).toBe(false);
        expect(regularAt('11:30 AM', '12:30 PM').available).toBe(false);
        expect(regularAt('12:30 PM', '2:00 PM').available).toBe(false);
        expect(regularAt('12:00 PM', '1:00 PM').reason).toMatch(/lunch/i);
    });
    it('regular workshops either side of lunch are fine', () => {
        expect(regularAt('10:30 AM', '12:00 PM').available).toBe(true);
        expect(regularAt('1:00 PM', '2:30 PM').available).toBe(true);
    });
    it('a private event sets its own hours: it may run through lunch', () => {
        expect(eventAt('10:30 AM', '12:30 PM').available).toBe(true);
        expect(eventAt('10:30 AM', '1:00 PM').available).toBe(true);
        expect(eventAt('10:30 AM', '4:30 PM').available).toBe(true); // a full-day event
        expect(eventAt('12:00 PM', '2:00 PM').available).toBe(true);
        expect(eventAt('1:00 PM', '3:00 PM').available).toBe(true);
    });
});
describe('events with their own hours (any times the studio sets)', () => {
    const DAY_EVENT = { startTime: '10:30 AM', endTime: '4:30 PM' };
    const EVENING_EVENT = { startTime: '5:00 PM', endTime: '11:30 PM' };
    it('both of those events are available on an empty day', () => {
        expect(check('events', DAY_EVENT, 14, []).remaining).toBe(25);
        expect(check('events', EVENING_EVENT, 14, []).remaining).toBe(25);
    });
    it('they are exactly 30 minutes apart, so they can both be booked', () => {
        expect(check('events', EVENING_EVENT, 14, [event(14, DAY_EVENT)]).available).toBe(true);
        expect(check('events', DAY_EVENT, 14, [event(14, EVENING_EVENT)]).available).toBe(true);
    });
    it('an event that starts inside the 30-minute gap after another is refused', () => {
        const tooSoon = { startTime: '4:45 PM', endTime: '8:00 PM' };
        expect(check('events', tooSoon, 14, [event(14, DAY_EVENT)]).available).toBe(false);
    });
    it('a long event blocks every regular class it overlaps, and nothing after it', () => {
        const booked = [event(14, DAY_EVENT)]; // 10:30 AM - 4:30 PM
        expect(check('pottery', REGULAR['10:30 AM'], 1, booked).available).toBe(false);
        expect(check('pottery', REGULAR['2:00 PM'], 1, booked).available).toBe(false);
        expect(check('pottery', REGULAR['4:00 PM'], 1, booked).available).toBe(false); // starts 4:00, inside the event
        expect(check('pottery', REGULAR['6:00 PM'], 1, booked).available).toBe(true);
        expect(check('pottery', REGULAR['8:00 PM'], 1, booked).available).toBe(true);
    });
    it('a class booked inside a long event blocks that event, but not the one after it', () => {
        const booked = [regular(3, REGULAR['2:00 PM'])];
        expect(check('events', DAY_EVENT, 14, booked).available).toBe(false);
        expect(check('events', EVENING_EVENT, 14, booked).available).toBe(true);
    });
    it('an evening class blocks the evening event, but not the day event', () => {
        const booked = [regular(3, REGULAR['6:00 PM'])];
        expect(check('events', EVENING_EVENT, 14, booked).available).toBe(false);
        expect(check('events', DAY_EVENT, 14, booked).available).toBe(true);
    });
    it('still needs a real time range inside one day: an event that ends after midnight is refused', () => {
        const overnight = { startTime: '10:00 PM', endTime: '1:00 AM' };
        const result = check('events', overnight, 14, []);
        expect(result.available).toBe(false);
        expect(result.reason).toBe(rules.INVALID_SLOT_REASON);
    });
});
describe('slots that cannot be real', () => {
    it('refuses a slot that ends before it starts, such as 10:30 PM to 12:30 PM', () => {
        const result = check('events', { startTime: '10:30 PM', endTime: '12:30 PM' }, 12, []);
        expect(result.available).toBe(false);
        expect(result.reason).toBe(rules.INVALID_SLOT_REASON);
        expect(check('pottery', { startTime: '10:30 PM', endTime: '12:30 PM' }, 2, []).available).toBe(false);
    });
    it('refuses a slot whose times cannot be read', () => {
        expect(check('pottery', { startTime: 'soon', endTime: 'later' }, 2, []).available).toBe(false);
        expect(check('pottery', {}, 2, []).available).toBe(false);
    });
    it('still counts a stored booking whose slot cannot be read, by its start time', () => {
        const odd = regular(12, { startTime: '2:00 PM', endTime: 'bad' });
        expect(check('pottery', REGULAR['2:00 PM'], 1, [odd]).available).toBe(false);
    });
});
describe('two checkouts at the same moment: the first one saved wins', () => {
    const slot = REGULAR['6:00 PM'];
    const lost = (mine, others) => rules.raceLost({ type: mine.type, people: mine.people, id: mine.id, slot: mine.slot, others });
    it('the later booking loses once the earlier ones fill the 12', () => {
        const first = regular(8, slot);
        const second = regular(6, slot);
        expect(lost(first, [second])).toBe(false);
        expect(lost(second, [first])).toBe(true);
    });
    it('both stay when they fit together', () => {
        const first = regular(5, slot);
        const second = regular(7, slot);
        expect(lost(first, [second])).toBe(false);
        expect(lost(second, [first])).toBe(false);
    });
    it('an event that arrives after a class loses; a class that arrives after an event loses', () => {
        const aClass = regular(2, REGULAR['6:00 PM']);
        const anEvent = event(14, EVENT['6:00 PM']);
        expect(lost(anEvent, [aClass])).toBe(true);
        expect(lost(aClass, [anEvent])).toBe(false);
        const earlierEvent = event(14, EVENT['6:00 PM']);
        const laterClass = regular(2, REGULAR['6:00 PM']);
        expect(lost(laterClass, [earlierEvent])).toBe(true);
    });
    it('bookings in different time windows do not affect each other', () => {
        const first = regular(12, REGULAR['4:00 PM']);
        const second = regular(12, REGULAR['6:00 PM']);
        expect(lost(second, [first])).toBe(false);
    });
});
describe('why a slot is unavailable (the code the website turns into a label)', () => {
    it('FULL: a regular workshop whose 12 seats are all taken', () => {
        const result = check('pottery', REGULAR['6:00 PM'], 1, [regular(12, REGULAR['6:00 PM'])]);
        expect(result.code).toBe(rules.UNAVAILABLE_CODES.FULL);
    });
    it('BOOKED: an event cannot have a time another booking already holds', () => {
        const result = check('events', EVENT['6:00 PM'], 12, [regular(1, REGULAR['6:00 PM'])]);
        expect(result.code).toBe(rules.UNAVAILABLE_CODES.BOOKED);
    });
    it('BOOKED: a regular workshop cannot share its time with an event', () => {
        const result = check('pottery', REGULAR['6:00 PM'], 1, [event(14, EVENT['6:00 PM'])]);
        expect(result.code).toBe(rules.UNAVAILABLE_CODES.BOOKED);
    });
    it('CLOSED: the lunch break and times that cannot be read', () => {
        expect(check('pottery', { startTime: '12:00 PM', endTime: '1:30 PM' }, 2, []).code).toBe(rules.UNAVAILABLE_CODES.CLOSED);
        expect(check('pottery', {}, 2, []).code).toBe(rules.UNAVAILABLE_CODES.CLOSED);
    });
    it('no code when the slot can be booked', () => {
        expect(check('events', EVENT['6:00 PM'], 12, []).code).toBeUndefined();
        expect(check('pottery', REGULAR['6:00 PM'], 2, []).code).toBeUndefined();
    });
});
