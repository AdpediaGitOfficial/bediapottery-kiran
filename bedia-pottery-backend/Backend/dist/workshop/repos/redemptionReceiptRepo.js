"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRedeemedSessionRepo = exports.getRedeemedVoucherRepo = void 0;
/**
 * Read-only lookups for the redemption receipt page. Kept apart from
 * workshopRepo so the receipt can be added or removed without touching it.
 */
const workshopBookingModel_1 = __importDefault(require("../models/workshopBookingModel"));
/** The voucher's own booking (the sale), when it has been redeemed. */
const getRedeemedVoucherRepo = async (voucherBookingId) => {
    return workshopBookingModel_1.default
        .findOne({ _id: voucherBookingId, bookingType: 'gift', giftStatus: 'redeemed', isDeleted: false })
        .select('giftDetails.voucherCode redeemedBookingId')
        .lean();
};
exports.getRedeemedVoucherRepo = getRedeemedVoucherRepo;
/** The session the redemption made, only when it points back at that voucher. */
const getRedeemedSessionRepo = async (sessionId, voucherBookingId) => {
    return workshopBookingModel_1.default
        .findOne({ _id: sessionId, redeemedFromBookingId: voucherBookingId, isDeleted: false })
        .select('bookingNumber bookingStatus bookingDate startTime endTime totalPeople customer.firstName customer.email workshopId')
        .lean();
};
exports.getRedeemedSessionRepo = getRedeemedSessionRepo;
