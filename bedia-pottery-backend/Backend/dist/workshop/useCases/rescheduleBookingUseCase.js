"use strict";
/**
 * Moving a paid booking to another date or slot — an admin action.
 *
 * Seats are never stored: the website counts the paid bookings on a date, so
 * once a booking moves, the slot it left is free for other customers at once.
 *
 * The new slot is judged by the same checks the website's booking flow uses (the
 * workshop's closed days, blocked times, lunch, seats, events and their 30-minute
 * gap), with no override. The booking's own seats are left out of that count, so
 * it never blocks its own move.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.rescheduleBookingUseCase = exports.getRescheduleOptionsUseCase = exports.evaluateRescheduleTarget = void 0;
const appError_1 = __importDefault(require("../../common/appError"));
const httpStatus_1 = require("../../common/httpStatus");
const objectIdParser_1 = require("../../utils/objectIdParser");
const blockedTimes_1 = require("../../utils/blockedTimes");
const uaeTime_1 = require("../../utils/uaeTime");
const rescheduleRules_1 = require("../../utils/rescheduleRules");
const blockedTimeRepo_1 = require("../../studio/repos/blockedTimeRepo");
const workshopRepo_1 = require("../repos/workshopRepo");
const potteryTrackingMailService_1 = require("../../services/potteryTrackingMailService");

const { REASONS } = rescheduleRules_1;
const fail = (message, status = httpStatus_1.HttpStatus.BAD_REQUEST) => new appError_1.default(message, status);

const assertId = (id, what = 'booking') => {
    if (!(0, objectIdParser_1.ObjectID)(id))
        throw fail(`Invalid ${what} reference`);
};

/** Loads the booking and its workshop, and refuses anything that cannot be moved at all. */
const loadMovableBooking = async (bookingId) => {
    assertId(bookingId);
    const booking = await (0, workshopRepo_1.getBookingForRescheduleRepo)(bookingId);
    if (!booking)
        throw fail(REASONS.notFound, httpStatus_1.HttpStatus.NOT_FOUND);
    const refusal = (0, rescheduleRules_1.reschedulableReason)(booking);
    if (refusal)
        throw fail(refusal);
    const workshop = await (0, workshopRepo_1.getWorkshopByIdRepo)(booking.workshopId.toString());
    if (!workshop || workshop.isDeleted || workshop.isActive === false)
        throw fail(REASONS.workshopOff);
    const slots = workshop.defaultSlots || [];
    const current = slots.find((slot) => String(slot._id) === String(booking.slotId));
    // A session that has already started cannot be moved (it is happening or done).
    if (current && (0, uaeTime_1.isUaeSlotInPast)(booking.bookingDate, current.startTime)) {
        throw fail(REASONS.finished);
    }
    // A gift session is valid until the voucher it came from expires.
    let giftValidity = booking.giftValidity;
    if (booking.redeemedFromBookingId) {
        const purchase = await (0, workshopRepo_1.getBookingForRescheduleRepo)(booking.redeemedFromBookingId);
        giftValidity = purchase?.giftValidity || giftValidity;
    }
    return { booking, workshop, slots, current, giftValidity };
};

/**
 * Can this booking go to this date and slot? Returns { ok, reason, remaining }.
 * Never throws for "no": the reason is what the admin is shown.
 */
const evaluateRescheduleTarget = async ({ booking, workshop, giftValidity, date, slot, now = Date.now() }) => {
    const no = (reason) => ({ ok: false, reason, remaining: 0 });
    if (String((0, blockedTimes_1.toDateKey)(booking.bookingDate)) === date && String(booking.slotId) === String(slot._id)) {
        return no(REASONS.sameSlot);
    }
    const closed = (0, rescheduleRules_1.workshopClosedReason)(workshop, date);
    if (closed)
        return no(closed);
    if ((0, uaeTime_1.isUaeSlotInPast)(date, slot.startTime, now))
        return no(REASONS.past);
    const validity = (0, rescheduleRules_1.giftValidityReason)(giftValidity, date);
    if (validity)
        return no(validity);
    const range = { startTime: slot.startTime, endTime: slot.endTime };
    if (await (0, blockedTimeRepo_1.findBlockForSlot)(date, range))
        return no(blockedTimes_1.SLOT_BLOCKED_REASON);
    const studio = await (0, workshopRepo_1.evaluateStudioSlot)({
        bookingDate: date,
        slot,
        bookingType: booking.bookingType,
        guests: booking.totalPeople,
        excludeBookingId: booking._id,
    });
    if (!studio.available)
        return no(studio.reason || REASONS.lostRace);
    return { ok: true, reason: null, remaining: studio.remaining };
};
exports.evaluateRescheduleTarget = evaluateRescheduleTarget;

const describeSlot = (slot) => ({
    slotId: String(slot._id),
    label: slot.label,
    startTime: slot.startTime,
    endTime: slot.endTime,
});

/**
 * What the admin screen needs to move a booking: where it is now, the blocks
 * on its current date that it could take down with it, and — once a date is
 * chosen — every slot of the workshop on that date with a yes/no and the reason.
 */
const getRescheduleOptionsUseCase = async ({ bookingId, date, now = Date.now() }) => {
    const { booking, workshop, slots, current, giftValidity } = await loadMovableBooking(bookingId);
    const currentDate = (0, blockedTimes_1.toDateKey)(booking.bookingDate);
    const result = {
        booking: {
            id: String(booking._id),
            bookingNumber: booking.bookingNumber,
            bookingType: booking.bookingType,
            workshopTitle: workshop.title,
            guests: booking.totalPeople,
            customerName: `${booking.customer?.firstName || ''} ${booking.customer?.lastName || ''}`.trim(),
            date: currentDate,
            slot: current ? describeSlot(current) : null,
        },
        // Blocks are not tied to bookings, so the admin picks which one (if any)
        // belonged to this booking: the ones on its current date that overlap its time.
        blocksOnCurrentDate: current
            ? (await (0, blockedTimeRepo_1.fetchBlockedTimesForDate)(currentDate))
                .filter((block) => (0, blockedTimes_1.doesBlockCoverSlot)(block, currentDate, { startTime: current.startTime, endTime: current.endTime }))
                .map((block) => ({
                id: String(block._id),
                allSlots: !!block.allSlots,
                startTime: block.startTime || null,
                endTime: block.endTime || null,
                reason: block.reason,
            }))
            : [],
        date: null,
        slots: [],
    };
    if (date !== undefined && date !== null && date !== '') {
        const newDate = (0, rescheduleRules_1.parseNewDate)(date);
        if (!newDate)
            throw fail(REASONS.badDate);
        result.date = newDate;
        for (const slot of slots) {
            const verdict = await evaluateRescheduleTarget({ booking, workshop, giftValidity, date: newDate, slot, now });
            result.slots.push({ ...describeSlot(slot), available: verdict.ok, reason: verdict.reason, remaining: verdict.remaining });
        }
    }
    return result;
};
exports.getRescheduleOptionsUseCase = getRescheduleOptionsUseCase;

/** Takes down the chosen blocks, only if they sit on the date the booking left. Never fails the move. */
const removeOldBlocks = async (blockIds, oldDate) => {
    const removed = [];
    const skipped = [];
    for (const id of blockIds || []) {
        try {
            if (!(0, objectIdParser_1.ObjectID)(id)) {
                skipped.push({ id, reason: 'Invalid block reference' });
                continue;
            }
            const onThatDay = (await (0, blockedTimeRepo_1.fetchBlockedTimesForDate)(oldDate)).find((block) => String(block._id) === String(id));
            if (!onThatDay) {
                skipped.push({ id, reason: 'That block is not on the booking\'s old date' });
                continue;
            }
            const done = await (0, blockedTimeRepo_1.deleteBlockedTimeById)(id);
            (done ? removed : skipped).push(done ? id : { id, reason: 'Already removed' });
        }
        catch (error) {
            console.error('RESCHEDULE: could not remove block', id, error?.message);
            skipped.push({ id, reason: 'Could not be removed' });
        }
    }
    return { removed, skipped };
};

/**
 * Moves the booking. Everything is checked first; the move itself is one
 * conditional write; a second count afterwards undoes the move if a booking
 * made at the same instant took the room.
 */
const rescheduleBookingUseCase = async ({ bookingId, date, slotId, reason, notifyCustomer = true, removeBlockIds = [], adminId, now = Date.now(), }) => {
    const newDate = (0, rescheduleRules_1.parseNewDate)(date);
    if (!newDate)
        throw fail(REASONS.badDate);
    assertId(slotId, 'slot');
    const note = String(reason || '').trim().slice(0, rescheduleRules_1.MAX_REASON_LENGTH);

    const { booking, workshop, slots, current, giftValidity } = await loadMovableBooking(bookingId);
    const slot = slots.find((candidate) => String(candidate._id) === String(slotId));
    if (!slot)
        throw fail(REASONS.noSlot);

    const verdict = await evaluateRescheduleTarget({ booking, workshop, giftValidity, date: newDate, slot, now });
    if (!verdict.ok)
        throw fail(verdict.reason, httpStatus_1.HttpStatus.CONFLICT);

    const from = {
        bookingDate: booking.bookingDate,
        slotId: booking.slotId,
        startTime: booking.startTime || current?.startTime,
        endTime: booking.endTime || current?.endTime,
    };
    const to = { bookingDate: newDate, slotId: slot._id, startTime: slot.startTime, endTime: slot.endTime };
    const entry = { from, to, at: new Date(now), by: adminId ? String(adminId) : undefined, reason: note || undefined };

    const moved = await (0, workshopRepo_1.moveBookingRepo)(booking, to, entry);
    if (!moved)
        throw fail(REASONS.changed, httpStatus_1.HttpStatus.CONFLICT);

    // Count again, with this booking now in place: a customer who booked the same
    // time at the same instant is counted too. If it no longer fits, put it back.
    try {
        const after = await (0, workshopRepo_1.evaluateStudioSlot)({
            bookingDate: newDate,
            slot,
            bookingType: booking.bookingType,
            guests: booking.totalPeople,
            excludeBookingId: booking._id,
        });
        if (!after.available) {
            await (0, workshopRepo_1.undoMoveBookingRepo)(moved, from);
            throw fail(REASONS.lostRace, httpStatus_1.HttpStatus.CONFLICT);
        }
    }
    catch (error) {
        if (error instanceof appError_1.default)
            throw error;
        // The check itself failed: do not leave a move nobody verified.
        await (0, workshopRepo_1.undoMoveBookingRepo)(moved, from).catch((undoError) => console.error('RESCHEDULE: could not undo', undoError?.message));
        throw error;
    }

    // The order keeps a copy of the date and slot; a failure here must not undo a good move.
    await (0, workshopRepo_1.updateOrderItemSlotRepo)(booking._id, to).catch((error) => console.error('RESCHEDULE: order item not updated', error?.message));

    const blocks = removeBlockIds && removeBlockIds.length
        ? await removeOldBlocks(removeBlockIds, (0, blockedTimes_1.toDateKey)(booking.bookingDate))
        : { removed: [], skipped: [] };

    let emailSent = false;
    if (notifyCustomer) {
        emailSent = await (0, potteryTrackingMailService_1.sendRescheduleMail)({
            booking: moved,
            workshopTitle: workshop.title,
            from: { date: (0, blockedTimes_1.toDateKey)(booking.bookingDate), startTime: from.startTime, endTime: from.endTime },
            to: { date: newDate, startTime: slot.startTime, endTime: slot.endTime },
        }).catch(() => false);
    }

    return {
        bookingId: String(moved._id),
        bookingNumber: moved.bookingNumber,
        from: { date: (0, blockedTimes_1.toDateKey)(booking.bookingDate), startTime: from.startTime, endTime: from.endTime },
        to: { date: newDate, startTime: slot.startTime, endTime: slot.endTime },
        emailSent,
        notifyCustomer: !!notifyCustomer,
        blocksRemoved: blocks.removed,
        blocksNotRemoved: blocks.skipped,
    };
};
exports.rescheduleBookingUseCase = rescheduleBookingUseCase;
