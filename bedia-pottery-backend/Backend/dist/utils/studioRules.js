"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.raceLost = exports.evaluateSlot = exports.checkSlotTimes = exports.occupiedSpan = exports.toSpan = exports.LUNCH_END = exports.LUNCH_START = exports.EVENT_GAP_MINUTES = exports.LUNCH_REASON = exports.INVALID_SLOT_REASON = void 0;
/**
 * How the studio's time is shared. The studio is one room, so every workshop's
 * slots on a date are looked at together.
 *
 *  - Regular workshops (Kids, Adults, Family) share ONE pool of 12 seats. Each
 *    booking takes from the same total, whichever category it is.
 *  - A private event (Kids Birthday, Adults Birthday, Corporate) takes 12-25
 *    guests and needs the time to be completely free. Once booked, nothing else
 *    can use that time.
 *  - Two events keep 30 minutes between them. A regular workshop needs no gap:
 *    it may start the moment an event ends (and an event the moment a regular
 *    workshop ends). There is none between regular workshops either.
 *  - 12:00-1:00 PM is the lunch break: no regular workshop may run in it. A
 *    private event sets its own hours (a full-day event may run through lunch);
 *    it is protected by its own times.
 *
 * Everything here is pure (no database), so the rules can be tested on their own.
 * `slot` is `{ startTime, endTime }` ("10:30 AM"); an `other` booking is
 * `{ id, type, people, slot }`.
 */
const slotCapacity_1 = require("./slotCapacity");
const slotOverlap_1 = require("./slotOverlap");
exports.INVALID_SLOT_REASON = 'This time slot is not available for booking.';
/**
 * Why a slot is unavailable, in one word the website can turn into a label:
 *  - FULL:   a regular workshop whose 12 seats are all taken;
 *  - BOOKED: another booking (or an event) already holds this time;
 *  - CLOSED: the time can never be booked (lunch break, unreadable times).
 */
exports.UNAVAILABLE_CODES = { FULL: 'FULL', BOOKED: 'BOOKED', CLOSED: 'CLOSED' };
exports.LUNCH_REASON = "This time slot falls in the studio's lunch break (12:00 PM to 1:00 PM).";
exports.EVENT_GAP_MINUTES = 30;
exports.LUNCH_START = 12 * 60;
exports.LUNCH_END = 13 * 60;
/** `[start, end)` in minutes since midnight, or null for a slot that cannot be read or ends before it starts. */
const toSpan = (slot) => {
    const start = (0, slotOverlap_1.parseTimeToMinutes)(slot?.startTime);
    const end = (0, slotOverlap_1.parseTimeToMinutes)(slot?.endTime);
    if (start === null || end === null || end <= start)
        return null;
    return { start, end };
};
exports.toSpan = toSpan;
/**
 * The time a booking keeps against another EVENT: an event also keeps the 30
 * minutes after it. Against a regular workshop an event keeps only its own hours
 * (see `conflicts`).
 */
const occupiedSpan = (type, span) => ({
    start: span.start,
    end: span.end + ((0, slotCapacity_1.isEventsBooking)(type) ? exports.EVENT_GAP_MINUTES : 0),
});
exports.occupiedSpan = occupiedSpan;
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
/**
 * Whether a slot may be booked at all, whatever else is booked: it must be a real
 * time range within one day. A regular workshop must also keep out of the lunch
 * break; a private event sets its own hours, so it may run through lunch.
 */
const checkSlotTimes = (type, slot) => {
    const span = (0, exports.toSpan)(slot);
    if (!span)
        return { ok: false, reason: exports.INVALID_SLOT_REASON };
    if ((0, slotCapacity_1.isEventsBooking)(type))
        return { ok: true };
    if (overlaps(span, { start: exports.LUNCH_START, end: exports.LUNCH_END })) {
        return { ok: false, reason: exports.LUNCH_REASON };
    }
    return { ok: true };
};
exports.checkSlotTimes = checkSlotTimes;
/**
 * Does an existing booking take any of the time this request would keep? Only
 * two events keep a 30-minute gap from each other; every other pair (event and
 * regular workshop, or two regular workshops) conflicts only on a real overlap.
 */
const conflicts = (type, request, other) => {
    const theirs = (0, exports.toSpan)(other.slot);
    if (!theirs) {
        // A stored slot that cannot be read still takes its time: fall back to the
        // plain overlap rule rather than ignoring it.
        return (0, slotOverlap_1.doSlotsOverlap)(request, other.slot || {});
    }
    const mine = (0, exports.toSpan)(request);
    if ((0, slotCapacity_1.isEventsBooking)(type) && (0, slotCapacity_1.isEventsBooking)(other.type)) {
        return overlaps((0, exports.occupiedSpan)(type, mine), (0, exports.occupiedSpan)(other.type, theirs));
    }
    return overlaps(mine, theirs);
};
const sum = (bookings) => bookings.reduce((total, b) => total + (Number(b.people) || 0), 0);
/**
 * Can `guests` guests book `slot` as a `type` booking, given what `others` already
 * hold (confirmed bookings and unpaid checkouts still inside their seat hold)?
 *
 * Returns `{ available, capacity, remaining, booked, reason }`. `remaining` is the
 * number to show: 25 for a free event slot, 12 minus the guests booked for a
 * regular workshop, and 0 whenever the slot cannot be booked.
 */
const evaluateSlot = ({ type, slot, guests = 0, others = [] }) => {
    const isEvent = (0, slotCapacity_1.isEventsBooking)(type);
    const capacity = isEvent ? slotCapacity_1.EXCLUSIVE_EVENT_SLOT_CAPACITY : slotCapacity_1.STANDARD_SLOT_CAPACITY;
    const blocked = (reason, booked = 0, code = exports.UNAVAILABLE_CODES.BOOKED) => ({
        available: false,
        capacity,
        remaining: 0,
        booked,
        reason,
        code,
    });
    const times = (0, exports.checkSlotTimes)(type, slot);
    if (!times.ok)
        return blocked(times.reason, 0, exports.UNAVAILABLE_CODES.CLOSED);
    const conflicting = others.filter((other) => conflicts(type, slot, other));
    if (isEvent) {
        // An event needs the time completely free.
        if (conflicting.length > 0)
            return blocked(slotCapacity_1.EVENT_SLOT_NOT_EXCLUSIVE_REASON, sum(conflicting));
        return {
            available: guests <= capacity,
            capacity,
            remaining: capacity,
            booked: 0,
            reason: guests <= capacity ? null : `Only ${capacity} seats available`,
        };
    }
    // A regular workshop cannot share time with an event.
    if (conflicting.some((other) => (0, slotCapacity_1.isEventsBooking)(other.type))) {
        return blocked(slotCapacity_1.SLOT_UNAVAILABLE_REASON, sum(conflicting));
    }
    const booked = sum(conflicting);
    const remaining = Math.max(0, capacity - booked);
    if (remaining <= 0)
        return blocked(slotCapacity_1.SLOT_UNAVAILABLE_REASON, booked, exports.UNAVAILABLE_CODES.FULL);
    const fits = guests <= remaining;
    return {
        available: fits,
        capacity,
        remaining,
        booked,
        reason: fits ? null : `Only ${remaining} seats remaining`,
    };
};
exports.evaluateSlot = evaluateSlot;
/**
 * The check made again right after a booking is saved, for two checkouts that
 * arrive at the same moment. The booking that was saved first wins: this one
 * loses if it would not fit once only the bookings created before it are counted.
 * `others` are the other bookings with their `id`s (this booking is not in them).
 */
const raceLost = ({ type, people, id, slot, others }) => {
    const earlier = others.filter((other) => String(other.id) < String(id));
    return !(0, exports.evaluateSlot)({ type, slot, guests: people, others: earlier }).available;
};
exports.raceLost = raceLost;
