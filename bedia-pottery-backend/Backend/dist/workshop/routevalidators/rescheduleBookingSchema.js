"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rescheduleOptionsQuerySchema = exports.rescheduleBookingSchema = void 0;
const objectIdPattern = '^[a-fA-F0-9]{24}$';
exports.rescheduleBookingSchema = {
    type: 'object',
    properties: {
        date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        slotId: { type: 'string', pattern: objectIdPattern },
        reason: { type: 'string', maxLength: 200, nullable: true },
        notifyCustomer: { type: 'boolean', nullable: true },
        removeBlockIds: {
            type: 'array',
            items: { type: 'string', pattern: objectIdPattern },
            maxItems: 10,
            nullable: true,
        },
    },
    required: ['date', 'slotId'],
    additionalProperties: false,
};
exports.rescheduleOptionsQuerySchema = {
    type: 'object',
    properties: {
        date: { type: 'string', nullable: true },
    },
    additionalProperties: false,
};
