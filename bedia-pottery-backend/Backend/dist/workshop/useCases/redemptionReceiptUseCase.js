"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRedemptionReceiptUseCase = exports.maskEmail = exports.maskVoucherCode = void 0;
/**
 * The page a redeemer lands on when they reopen their redeem link.
 *
 * The link is also in the buyer's email and on the voucher PDF, so the receipt
 * carries only what is safe for the buyer to see too: the booking reference and
 * session, the redeemer's first name, and a partly hidden voucher code and email.
 * It never returns the phone, the address or the full email.
 *
 *   upcoming  - the session is today or later: the full receipt
 *   completed - the workshop day has passed: a thank-you with the date only
 *   cancelled - the session was cancelled: asks them to contact the studio
 *
 * Anything else (unknown link, voucher not redeemed, session removed) is "not
 * found", the same answer for every case so a link reveals nothing by itself.
 */
const objectIdParser_1 = require("../../utils/objectIdParser");
const uaeTime_1 = require("../../utils/uaeTime");
const appError_1 = require("../../common/appError");
const httpStatus_1 = require("../../common/httpStatus");
const redemptionReceiptRepo_1 = require("../repos/redemptionReceiptRepo");
const workshopRepo_1 = require("../repos/workshopRepo");
/** "BP9F3A21C7" -> "BP9F...C7"; short codes keep only their first two characters. */
const maskVoucherCode = (code) => {
    const text = String(code ?? '').trim();
    if (text.length <= 6)
        return text ? `${text.slice(0, 2)}****` : '';
    return `${text.slice(0, 4)}...${text.slice(-2)}`;
};
exports.maskVoucherCode = maskVoucherCode;
/** "sonia@gmail.com" -> "so***@gmail.com". The domain stays visible: it is where typos hide. */
const maskEmail = (email) => {
    const text = String(email ?? '').trim();
    const at = text.lastIndexOf('@');
    if (at < 1)
        return '';
    const local = text.slice(0, at);
    const domain = text.slice(at);
    const keep = local.length <= 2 ? 1 : 2;
    return `${local.slice(0, keep)}***${domain}`;
};
exports.maskEmail = maskEmail;
const notFound = () => new appError_1.default('Receipt not available', httpStatus_1.HttpStatus.NOT_FOUND);
const getRedemptionReceiptUseCase = async (voucherBookingId, now = Date.now()) => {
    if (typeof voucherBookingId !== 'string' || !(0, objectIdParser_1.ObjectID)(voucherBookingId)) {
        throw notFound();
    }
    const voucher = await (0, redemptionReceiptRepo_1.getRedeemedVoucherRepo)(voucherBookingId);
    if (!voucher?.redeemedBookingId)
        throw notFound();
    const session = await (0, redemptionReceiptRepo_1.getRedeemedSessionRepo)(voucher.redeemedBookingId, voucherBookingId);
    if (!session)
        throw notFound();
    if (session.bookingStatus === 'cancelled') {
        return { status: 'cancelled' };
    }
    // Over once the whole workshop day has gone by, in UAE time.
    const endOfDay = (0, uaeTime_1.getUaeSlotInstant)(session.bookingDate, undefined);
    const finished = session.bookingStatus === 'completed' || session.bookingStatus === 'collected';
    if (finished || (endOfDay !== null && now > endOfDay)) {
        return { status: 'completed', bookingDate: session.bookingDate };
    }
    const workshop = session.workshopId ? await (0, workshopRepo_1.getWorkshopByIdRepo)(String(session.workshopId)) : null;
    const firstName = String(session.customer?.firstName ?? '').trim();
    return {
        status: 'upcoming',
        receipt: {
            bookingNumber: session.bookingNumber,
            workshopTitle: workshop?.title ?? '',
            bookingDate: session.bookingDate,
            startTime: session.startTime,
            endTime: session.endTime,
            guests: session.totalPeople,
            firstName: firstName && firstName !== '-' ? firstName : '',
            voucherCode: (0, exports.maskVoucherCode)(voucher.giftDetails?.voucherCode),
            email: (0, exports.maskEmail)(session.customer?.email),
        },
    };
};
exports.getRedemptionReceiptUseCase = getRedemptionReceiptUseCase;
