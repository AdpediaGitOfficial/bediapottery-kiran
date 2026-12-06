"use strict";
/**
 * The rules for moving a paid booking to another date or slot.
 *
 * Pure, so they can be tested without a database. The studio rules that decide
 * whether the new slot has room (seats, events, lunch, blocked times) are NOT
 * here: the use case asks the same checks the website's booking flow asks, so
 * an admin can never move a booking somewhere a customer could not book.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.workshopClosedReason = exports.giftValidityReason = exports.reschedulableReason = exports.parseNewDate = exports.MAX_REASON_LENGTH = exports.RESCHEDULABLE_BOOKING_TYPES = exports.REASONS = void 0;
const blockedTimes_1 = require("./blockedTimes");

/** Booking types sold from the pottery site. `normal` belongs to the main (Privé) app and is never touched here. */
exports.RESCHEDULABLE_BOOKING_TYPES = ['pottery', 'events', 'gift'];
exports.MAX_REASON_LENGTH = 200;

exports.REASONS = {
    notFound: 'Booking not found',
    otherApp: 'This booking belongs to the main site and cannot be moved here.',
    notPaid: 'Only a paid booking can be moved.',
    cancelled: 'This booking is cancelled or refunded, so it cannot be moved.',
    finished: 'This booking has already taken place, so it cannot be moved.',
    noDate: 'This booking has no date and slot yet, so there is nothing to move.',
    noSlot: 'That time is not one of this workshop\'s slots.',
    workshopOff: 'This workshop is switched off, so its bookings cannot be moved.',
    sameSlot: 'The booking is already on that date and slot.',
    past: 'That time has already passed.',
    badDate: 'Choose a valid date (YYYY-MM-DD).',
    changed: 'This booking was changed while you were moving it. Please reload and try again.',
    lostRace: 'That time was just taken by another booking. The booking was not moved.',
};

/**
 * "2026-12-06" as given, only when it is a real calendar day; anything else
 * (an ISO timestamp, "2026-02-30", a number) is refused so the stored date
 * always has the plain shape the rest of the system matches on.
 */
const parseNewDate = (value) => {
    if (typeof value !== 'string')
        return null;
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match)
        return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day)
        return null;
    return match[0];
};
exports.parseNewDate = parseNewDate;

/**
 * Why this booking cannot be moved at all, or null when it can. Whether the
 * date has already passed is checked separately, against the slot's start time.
 */
const reschedulableReason = (booking) => {
    if (!booking || booking.isDeleted)
        return exports.REASONS.notFound;
    if (!exports.RESCHEDULABLE_BOOKING_TYPES.includes(booking.bookingType))
        return exports.REASONS.otherApp;
    if (booking.paymentStatus === 'refunded' || booking.bookingStatus === 'cancelled')
        return exports.REASONS.cancelled;
    if (booking.paymentStatus !== 'paid')
        return exports.REASONS.notPaid;
    // A gift voucher that has not been redeemed is the sale, with no date yet.
    if (!booking.bookingDate || !booking.slotId)
        return exports.REASONS.noDate;
    // The workshop has been run, or the pieces are already on their journey.
    if (['completed', 'collected'].includes(booking.bookingStatus) || booking.tracking?.status) {
        return exports.REASONS.finished;
    }
    return null;
};
exports.reschedulableReason = reschedulableReason;

/** A gift session must still fall inside the voucher's validity. Null when it does, or when there is no limit. */
const giftValidityReason = (validity, date) => {
    if (!validity)
        return null;
    const until = (0, blockedTimes_1.toDateKey)(validity);
    if (!until)
        return null;
    // `validity` is an instant; compare as UAE calendar days like every other date here.
    const untilUae = new Date(new Date(validity).getTime() + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return date > untilUae ? `This gift voucher is valid until ${untilUae}, so the session cannot be moved past it.` : null;
};
exports.giftValidityReason = giftValidityReason;

/**
 * The workshop's own closed dates and weekdays, worded and decided exactly as
 * the website's availability check does it.
 */
const workshopClosedReason = (workshop, date) => {
    if ((workshop.nonAvailabilityDates || []).includes(date)) {
        return 'Workshop not available on this date';
    }
    const day = new Date(date).toLocaleDateString('en-US', { weekday: 'long' });
    if ((workshop.nonAvailabilityDays || []).includes(day)) {
        return `Workshop not available on ${day}`;
    }
    return null;
};
exports.workshopClosedReason = workshopClosedReason;
