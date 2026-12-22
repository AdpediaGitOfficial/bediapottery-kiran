"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRedemptionReceipt = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const httpStatus_1 = require("../../common/httpStatus");
const redemptionReceiptUseCase_1 = require("../useCases/redemptionReceiptUseCase");
// GET /workshop/redeem/receipt/:bookingId  (public, read-only)
exports.getRedemptionReceipt = (0, express_async_handler_1.default)(async (req, res) => {
    const result = await (0, redemptionReceiptUseCase_1.getRedemptionReceiptUseCase)(req.params.bookingId);
    // It follows the live booking (a reschedule changes it), so never cache it.
    res.set('Cache-Control', 'no-store');
    res.status(httpStatus_1.HttpStatus.OK).json({ success: true, result });
});
