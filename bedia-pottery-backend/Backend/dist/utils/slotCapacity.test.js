"use strict";
/**
 * The studio's two capacities and which bookings count as a private event. How the
 * capacities are applied (sharing, the 30-minute gap, lunch) is in studioRules.test.js.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const slotCapacity_1 = require("./slotCapacity");
describe('isEventsBooking', () => {
    it('recognises the events type however it is cased or padded', () => {
        expect((0, slotCapacity_1.isEventsBooking)('events')).toBe(true);
        expect((0, slotCapacity_1.isEventsBooking)('Events')).toBe(true);
        expect((0, slotCapacity_1.isEventsBooking)(' EVENTS ')).toBe(true);
    });
    it('is false for every other booking type, so those are regular workshops', () => {
        expect((0, slotCapacity_1.isEventsBooking)('normal')).toBe(false);
        expect((0, slotCapacity_1.isEventsBooking)('pottery')).toBe(false);
        expect((0, slotCapacity_1.isEventsBooking)('gift')).toBe(false);
        expect((0, slotCapacity_1.isEventsBooking)(undefined)).toBe(false);
        expect((0, slotCapacity_1.isEventsBooking)(null)).toBe(false);
    });
});
describe('capacities', () => {
    it('regular workshops share 12 and an event may take up to 25', () => {
        expect(slotCapacity_1.STANDARD_SLOT_CAPACITY).toBe(12);
        expect(slotCapacity_1.EXCLUSIVE_EVENT_SLOT_CAPACITY).toBe(25);
    });
    it('the refusal for an event says it needs the whole slot', () => {
        expect(slotCapacity_1.EVENT_SLOT_NOT_EXCLUSIVE_REASON).toMatch(/whole slot/);
        expect(slotCapacity_1.EVENT_SLOT_NOT_EXCLUSIVE_REASON).toMatch(/25/);
    });
});
