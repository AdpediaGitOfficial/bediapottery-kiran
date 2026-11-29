"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertEventGuestCount = exports.EVENT_GUESTS_MISMATCH_MESSAGE = exports.EVENT_GUEST_RANGE_MESSAGE = exports.MAX_EVENT_GUESTS = exports.MIN_EVENT_GUESTS = void 0;
const appError_1 = __importDefault(require("../common/appError"));
const slotCapacity_1 = require("./slotCapacity");
/**
 * Corporate events are booked for 12 to 25 guests, split between wheel pottery
 * and handbuilding. The page enforces this, but the server prices and books
 * whatever it is sent, so it checks the same rules before pricing.
 */
exports.MIN_EVENT_GUESTS = 12;
exports.MAX_EVENT_GUESTS = 25;
exports.EVENT_GUEST_RANGE_MESSAGE = `Corporate events are booked for ${exports.MIN_EVENT_GUESTS} to ${exports.MAX_EVENT_GUESTS} guests.`;
exports.EVENT_GUESTS_MISMATCH_MESSAGE = 'The wheel pottery and handbuilding guests must add up to the number of guests.';
const count = (value) => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
};
/**
 * Throws unless an events booking has 12-25 guests that match the wheel and
 * handbuilding split. Other booking types are left alone. A booking that sends
 * no split at all is checked on the guest count only.
 */
const assertEventGuestCount = (bookingType, items) => {
    if (!(0, slotCapacity_1.isEventsBooking)(bookingType))
        return;
    const lines = Array.isArray(items) ? items : [];
    const people = lines.reduce((sum, item) => sum + count(item?.people), 0);
    const handBuild = lines.reduce((sum, item) => sum + count(item?.handBuild), 0);
    const wheelPottery = lines.reduce((sum, item) => sum + count(item?.wheelPottery), 0);
    if (people < exports.MIN_EVENT_GUESTS || people > exports.MAX_EVENT_GUESTS) {
        throw new appError_1.default(exports.EVENT_GUEST_RANGE_MESSAGE, 400);
    }
    if (handBuild + wheelPottery > 0 && handBuild + wheelPottery !== people) {
        throw new appError_1.default(exports.EVENT_GUESTS_MISMATCH_MESSAGE, 400);
    }
};
exports.assertEventGuestCount = assertEventGuestCount;
