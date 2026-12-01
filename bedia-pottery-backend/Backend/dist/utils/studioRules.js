"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.raceLost = exports.evaluateSlot = exports.checkSlotTimes = exports.occupiedSpan = exports.toSpan = exports.EVENT_LUNCH_LIMIT = exports.LUNCH_END = exports.LUNCH_START = exports.EVENT_GAP_MINUTES = exports.LUNCH_REASON = exports.INVALID_SLOT_REASON = void 0;
/**
 * How the studio's time is shared. The studio is one room, so every workshop's
 * slots on a date are looked at together.
 *
 *  - Regular workshops (Kids, Adults, Family) share ONE pool of 12 seats. Each
 *    booking takes from the same total, whichever category it is.
 *  - A private event (Kids Birthday, Adults Birthday, Corporate) takes 12-25
 *    guests and needs the time to be completely free. Once booked, nothing else
 *    can use that time.
 *  - After an event nothing may start for 30 minutes. There is no gap before an
 *    event and none between regular workshops.
 *  - 12:00-1:00 PM is the lunch break: no regular workshop may run in it, and an
 *    event may only run into it up to 12:30.
 *
 * Everything here is pure (no database), so the rules can be tested on their own.
 * `slot` is `{ startTime, endTime }` ("10:30 AM"); an `other` booking is
 * `{ id, type, people, slot }`.
 */
const slotCapacity_1 = require("./slotCapacity");
const slotOverlap_1 = require("./slotOverlap");
exports.INVALID_SLOT_REASON = 'This time slot is not available for booking.';
exports.LUNCH_REASON = "This time slot falls in the studio's lunch break (12:00 PM to 1:00 PM).";
exports.EVENT_GAP_MINUTES = 30;
exports.LUNCH_START = 12 * 60;
exports.LUNCH_END = 13 * 60;
/** An event may run into the lunch break, but only up to here. */
exports.EVENT_LUNCH_LIMIT = 12 * 60 + 30;
/** `[start, end)` in minutes since midnight, or null for a slot that cannot be read or ends before it starts. */
const toSpan = (slot) => {
    const start = (0, slotOverlap_1.parseTimeToMinutes)(slot?.startTime);
    const end = (0, slotOverlap_1.parseTimeToMinutes)(slot?.endTime);
    if (start === null || end === null || end <= start)
        return null;
    return { start, end };
};
exports.toSpan = toSpan;
/** The time a booking keeps: an event also keeps the 30 minutes after it. */
const occupiedSpan = (type, span) => ({
    start: span.start,
    end: span.end + ((0, slotCapacity_1.isEventsBooking)(type) ? exports.EVENT_GAP_MINUTES : 0),
});
exports.occupiedSpan = occupiedSpan;
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
/**
 * Whether a slot may be booked at all, whatever else is booked: it must be a real
 * time range, and it must respect the lunch break.
 */
const checkSlotTimes = (type, slot) => {
    const span = (0, exports.toSpan)(slot);
    if (!span)
        return { ok: false, reason: exports.INVALID_SLOT_REASON };
    const touchesLunch = overlaps(span, { start: exports.LUNCH_START, end: exports.LUNCH_END });
    if (!touchesLunch)
        return { ok: true };
    // A morning event may run into lunch, but only until 12:30.
    if ((0, slotCapacity_1.isEventsBooking)(type) && span.start < exports.LUNCH_START && span.end <= exports.EVENT_LUNCH_LIMIT) {
        return { ok: true };
    }
    return { ok: false, reason: exports.LUNCH_REASON };
};
exports.checkSlotTimes = checkSlotTimes;
/** Does an existing booking take any of the time this request would keep? */
const conflicts = (request, mine, other) => {
    const theirs = (0, exports.toSpan)(other.slot);
    if (!theirs) {
        // A stored slot that cannot be read still takes its time: fall back to the
        // plain overlap rule rather than ignoring it.
        return (0, slotOverlap_1.doSlotsOverlap)(request, other.slot || {});
    }
    return overlaps(mine, (0, exports.occupiedSpan)(other.type, theirs));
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
    const blocked = (reason, booked = 0) => ({
        available: false,
        capacity,
        remaining: 0,
        booked,
        reason,
    });
    const times = (0, exports.checkSlotTimes)(type, slot);
    if (!times.ok)
        return blocked(times.reason);
    const mine = (0, exports.occupiedSpan)(type, (0, exports.toSpan)(slot));
    const conflicting = others.filter((other) => conflicts(slot, mine, other));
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
    // A regular workshop cannot share with an event (or its 30-minute gap).
    if (conflicting.some((other) => (0, slotCapacity_1.isEventsBooking)(other.type))) {
        return blocked(slotCapacity_1.SLOT_UNAVAILABLE_REASON, sum(conflicting));
    }
    const booked = sum(conflicting);
    const remaining = Math.max(0, capacity - booked);
    if (remaining <= 0)
        return blocked(slotCapacity_1.SLOT_UNAVAILABLE_REASON, booked);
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
