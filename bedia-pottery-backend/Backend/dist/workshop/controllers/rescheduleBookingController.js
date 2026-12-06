"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.rescheduleBooking = exports.getRescheduleOptions = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const rescheduleBookingUseCase_1 = require("../useCases/rescheduleBookingUseCase");
/** Admin: where a booking is now, and which slots it could move to on a chosen date. */
exports.getRescheduleOptions = (0, express_async_handler_1.default)(async (req, res) => {
    const result = await (0, rescheduleBookingUseCase_1.getRescheduleOptionsUseCase)({
        bookingId: req.params.id,
        date: req.query?.date,
    });
    res.status(200).json({
        success: true,
        message: 'Reschedule options fetched successfully',
        result,
    });
});
/** Admin: move a paid booking to another date or slot, and tell the customer. */
exports.rescheduleBooking = (0, express_async_handler_1.default)(async (req, res) => {
    const result = await (0, rescheduleBookingUseCase_1.rescheduleBookingUseCase)({
        bookingId: req.params.id,
        date: req.body.date,
        slotId: req.body.slotId,
        reason: req.body.reason,
        notifyCustomer: req.body.notifyCustomer !== false,
        removeBlockIds: req.body.removeBlockIds,
        adminId: req.user?.email || req.user?.userId || req.user?.id,
    });
    const emailNote = !result.notifyCustomer
        ? ''
        : result.emailSent
            ? ' and the customer has been emailed'
            : ', but the email to the customer could not be sent';
    res.status(200).json({
        success: true,
        message: `Booking moved${emailNote}`,
        result,
    });
});
