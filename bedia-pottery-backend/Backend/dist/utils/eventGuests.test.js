"use strict";
/**
 * Corporate events take 12 to 25 guests, split between wheel pottery and
 * handbuilding. The server checks it because it books and prices whatever it is
 * sent.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require("fs");
const path = require("path");
const eventGuests_1 = require("./eventGuests");
const check = (bookingType, items) => () => (0, eventGuests_1.assertEventGuestCount)(bookingType, items);
describe('assertEventGuestCount', () => {
    it('accepts 12 to 25 guests that match the split', () => {
        expect(check('events', [{ people: 12, wheelPottery: 12, handBuild: 0 }])).not.toThrow();
        expect(check('events', [{ people: 20, wheelPottery: 8, handBuild: 12 }])).not.toThrow();
        expect(check('events', [{ people: 25, wheelPottery: 16, handBuild: 9 }])).not.toThrow();
    });
    it('refuses fewer than 12 and more than 25 guests', () => {
        expect(check('events', [{ people: 11, wheelPottery: 11, handBuild: 0 }])).toThrow(eventGuests_1.EVENT_GUEST_RANGE_MESSAGE);
        expect(check('events', [{ people: 26, wheelPottery: 16, handBuild: 10 }])).toThrow(eventGuests_1.EVENT_GUEST_RANGE_MESSAGE);
        expect(check('events', [])).toThrow(eventGuests_1.EVENT_GUEST_RANGE_MESSAGE);
    });
    it('refuses a split that does not add up to the guests', () => {
        // the Book now bug: 20 chosen, but the count sent was the starting 12
        expect(check('events', [{ people: 12, wheelPottery: 8, handBuild: 12 }])).toThrow(eventGuests_1.EVENT_GUESTS_MISMATCH_MESSAGE);
        expect(check('events', [{ people: 20, wheelPottery: 5, handBuild: 5 }])).toThrow(eventGuests_1.EVENT_GUESTS_MISMATCH_MESSAGE);
    });
    it('counts guests across several lines', () => {
        expect(check('events', [
            { people: 8, wheelPottery: 8, handBuild: 0 },
            { people: 6, wheelPottery: 0, handBuild: 6 },
        ])).not.toThrow();
    });
    it('checks only the guest count when no split is sent', () => {
        expect(check('events', [{ people: 15 }])).not.toThrow();
        expect(check('events', [{ people: 5 }])).toThrow(eventGuests_1.EVENT_GUEST_RANGE_MESSAGE);
    });
    it('reads the type however it is cased, and leaves other types alone', () => {
        expect(check(' Events ', [{ people: 3 }])).toThrow();
        for (const type of ['normal', 'pottery', 'gift', undefined]) {
            expect(check(type, [{ people: 1 }])).not.toThrow();
            expect(check(type, [{ people: 40, wheelPottery: 1 }])).not.toThrow();
        }
    });
    it('refuses with a 400 the customer can read', () => {
        try {
            (0, eventGuests_1.assertEventGuestCount)('events', [{ people: 3 }]);
            throw new Error('did not throw');
        }
        catch (error) {
            expect(error.statusCode).toBe(400);
            expect(error.message).toBe('Corporate events are booked for 12 to 25 guests.');
        }
    });
});
describe('where it is applied', () => {
    // Every route that books an event must run the check before it prices the line.
    const source = fs.readFileSync(path.join(__dirname, '../workshop/useCases/workshopUseCase.js'), 'utf8');
    it('runs in all four booking routes', () => {
        const calls = source.match(/assertEventGuestCount\)\(/g) || [];
        expect(calls).toHaveLength(4);
        for (const subject of ['data.bookingType, workshopInput.items', 'bookingType, [{ people, handBuild, wheelPottery }]', 'group.bookingType, group.items', 'entry.bookingType, entry.items']) {
            expect(source).toContain(`assertEventGuestCount)(${subject})`);
        }
    });
});
