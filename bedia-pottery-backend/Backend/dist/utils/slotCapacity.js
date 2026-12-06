"use strict";
/**
 * Capacities and the plain-language refusals for the studio's two kinds of
 * booking. How they are applied (sharing, the gap between events, lunch) lives in
 * `studioRules.js`.
 *
 * Regular workshops (Kids, Adults, Family) share one pool of 12 seats. A private
 * event (Kids Birthday, Adults Birthday, Corporate) takes 12-25 guests and the
 * whole time slot for itself.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EVENT_SLOT_NOT_EXCLUSIVE_REASON = exports.SLOT_UNAVAILABLE_REASON = exports.isEventsBooking = exports.EXCLUSIVE_EVENT_SLOT_CAPACITY = exports.STANDARD_SLOT_CAPACITY = void 0;
exports.STANDARD_SLOT_CAPACITY = 12;
exports.EXCLUSIVE_EVENT_SLOT_CAPACITY = 25;
const isEventsBooking = (bookingType) => String(bookingType ?? '')
    .trim()
    .toLowerCase() === 'events';
exports.isEventsBooking = isEventsBooking;
exports.SLOT_UNAVAILABLE_REASON = 'This time slot is unavailable.';
exports.EVENT_SLOT_NOT_EXCLUSIVE_REASON = `This time slot is unavailable. An event takes the whole slot (up to ${exports.EXCLUSIVE_EVENT_SLOT_CAPACITY} guests), and another booking already has this time.`;
