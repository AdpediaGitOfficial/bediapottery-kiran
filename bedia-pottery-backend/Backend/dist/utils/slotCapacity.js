"use strict";
/**
 * The studio is one shared room, so a slot's capacity is a studio-wide fact
 * rather than a per-workshop one (see `slotOverlap.ts` for how overlapping
 * slots are gathered).
 *
 * Normally that room seats 12. An `events` booking may take up to 25, and it
 * takes the room for itself: a slot is either free for an event (25 seats) or
 * unavailable (another booking already has that time). An event never shows or
 * gets a part-room number such as "9 left".
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EVENT_SLOT_NOT_EXCLUSIVE_REASON = exports.isEventBlockedByExistingBookings = exports.resolveSlotCapacity = exports.isEventsBooking = exports.EXCLUSIVE_EVENT_SLOT_CAPACITY = exports.STANDARD_SLOT_CAPACITY = void 0;
exports.STANDARD_SLOT_CAPACITY = 12;
exports.EXCLUSIVE_EVENT_SLOT_CAPACITY = 25;
const isEventsBooking = (bookingType) => String(bookingType ?? '')
    .trim()
    .toLowerCase() === 'events';
exports.isEventsBooking = isEventsBooking;
/**
 * Seats available for this slot, given what is already booked in it.
 *
 * `standardCapacity` lets a caller pass the slot's own configured capacity for
 * ordinary bookings; it is ignored for events, which are governed by the
 * studio-wide rule above: 25 while the slot is free, none once anything is
 * booked in it.
 */
const resolveSlotCapacity = (bookingType, bookedCount, standardCapacity) => {
    if ((0, exports.isEventsBooking)(bookingType)) {
        return bookedCount > 0 ? 0 : exports.EXCLUSIVE_EVENT_SLOT_CAPACITY;
    }
    const configured = Number(standardCapacity);
    return Number.isFinite(configured) && configured > 0 ? configured : exports.STANDARD_SLOT_CAPACITY;
};
exports.resolveSlotCapacity = resolveSlotCapacity;
/**
 * True when an events booking wants a slot that already has a booking in it, of
 * any size. Used to explain the refusal. (`guests` is no longer needed: an event
 * does not share the room, however few guests it has.)
 */
const isEventBlockedByExistingBookings = (bookingType, bookedCount) => (0, exports.isEventsBooking)(bookingType) && bookedCount > 0;
exports.isEventBlockedByExistingBookings = isEventBlockedByExistingBookings;
exports.EVENT_SLOT_NOT_EXCLUSIVE_REASON = `This time slot is unavailable. An event takes the whole slot (up to ${exports.EXCLUSIVE_EVENT_SLOT_CAPACITY} guests), and another booking already has this time.`;
