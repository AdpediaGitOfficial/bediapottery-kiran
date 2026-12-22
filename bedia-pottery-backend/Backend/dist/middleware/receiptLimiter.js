"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.receiptLimiter = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
// The redemption receipt is public, so it is limited per IP. A person reopening
// their link needs a handful of requests; this stops link-guessing.
exports.receiptLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: { success: false, message: 'Too many requests, please try again later' },
    standardHeaders: true,
    legacyHeaders: false,
});
