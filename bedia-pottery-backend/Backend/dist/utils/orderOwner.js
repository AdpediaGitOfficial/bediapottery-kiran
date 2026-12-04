"use strict";
/**
 * Which app owns an order.
 *
 * Two apps share one database and one Stripe account: the Bedia Pottery app and
 * the main (Privé) app. An order belongs to the pottery app when any of its
 * bookings was sold from the pottery site — the same rule that sends the customer
 * back to the pottery site after checkout. Everything else belongs to the main app.
 *
 * Each app confirms only its own orders, so a customer gets exactly one
 * confirmation email, in the design of the app they booked on.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPotteryOrder = exports.POTTERY_BOOKING_TYPES = void 0;
/** Booking types sold from the pottery front end rather than the main site. */
exports.POTTERY_BOOKING_TYPES = ['gift', 'pottery', 'events'];
/** True when at least one booking type belongs to the pottery site. */
const isPotteryOrder = (bookingTypes = []) => bookingTypes.some((type) => exports.POTTERY_BOOKING_TYPES.includes(type));
exports.isPotteryOrder = isPotteryOrder;
