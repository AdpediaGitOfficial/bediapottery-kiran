"use strict";
/** The two admin endpoints: what they pass to the use case, and what they answer. */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('../useCases/rescheduleBookingUseCase', () => ({
    getRescheduleOptionsUseCase: jest.fn(),
    rescheduleBookingUseCase: jest.fn(),
}));
const Ajv = require('ajv');
const useCases = require('../useCases/rescheduleBookingUseCase');
const { rescheduleBooking, getRescheduleOptions } = require('./rescheduleBookingController');
const { rescheduleBookingSchema, rescheduleOptionsQuerySchema } = require('../routevalidators/rescheduleBookingSchema');

const run = async (handler, req) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    await handler(req, res, next);
    return { res, next };
};
const ID = '6a8d776872270315b88c5001';
const SLOT = '6a8d776872270315b88c50a1';
beforeEach(() => jest.resetAllMocks());

describe('POST reschedule', () => {
    const done = (over = {}) => ({ bookingNumber: 'WB-1', notifyCustomer: true, emailSent: true, ...over });
    it('passes the admin\'s choices on and says the customer was emailed', async () => {
        useCases.rescheduleBookingUseCase.mockResolvedValue(done());
        const { res } = await run(rescheduleBooking, {
            params: { id: ID }, user: { email: 'admin@bediapottery.ae' },
            body: { date: '2099-03-09', slotId: SLOT, reason: 'Asked', removeBlockIds: [ID] },
        });
        expect(useCases.rescheduleBookingUseCase).toHaveBeenCalledWith({
            bookingId: ID, date: '2099-03-09', slotId: SLOT, reason: 'Asked', notifyCustomer: true, removeBlockIds: [ID], adminId: 'admin@bediapottery.ae',
        });
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, message: 'Booking moved and the customer has been emailed' }));
    });
    it('says so when the email did not go', async () => {
        useCases.rescheduleBookingUseCase.mockResolvedValue(done({ emailSent: false }));
        const { res } = await run(rescheduleBooking, { params: { id: ID }, body: { date: '2099-03-09', slotId: SLOT } });
        expect(res.json.mock.calls[0][0].message).toMatch(/email to the customer could not be sent/);
    });
    it('says nothing about email when the admin chose not to send one', async () => {
        useCases.rescheduleBookingUseCase.mockResolvedValue(done({ notifyCustomer: false, emailSent: false }));
        const { res } = await run(rescheduleBooking, { params: { id: ID }, body: { date: '2099-03-09', slotId: SLOT, notifyCustomer: false } });
        expect(useCases.rescheduleBookingUseCase).toHaveBeenCalledWith(expect.objectContaining({ notifyCustomer: false }));
        expect(res.json.mock.calls[0][0].message).toBe('Booking moved');
    });
    it('hands a refusal to the error handler instead of answering', async () => {
        const error = Object.assign(new Error('That time has already passed.'), { statusCode: 409 });
        useCases.rescheduleBookingUseCase.mockRejectedValue(error);
        const { res, next } = await run(rescheduleBooking, { params: { id: ID }, body: { date: '2099-03-09', slotId: SLOT } });
        expect(next).toHaveBeenCalledWith(error);
        expect(res.json).not.toHaveBeenCalled();
    });
});

describe('GET reschedule-options', () => {
    it('passes the chosen date on', async () => {
        useCases.getRescheduleOptionsUseCase.mockResolvedValue({ slots: [] });
        const { res } = await run(getRescheduleOptions, { params: { id: ID }, query: { date: '2099-03-09' } });
        expect(useCases.getRescheduleOptionsUseCase).toHaveBeenCalledWith({ bookingId: ID, date: '2099-03-09' });
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, result: { slots: [] } }));
    });
});

describe('what the routes accept', () => {
    const ajv = new Ajv();
    const body = ajv.compile(rescheduleBookingSchema);
    const query = ajv.compile(rescheduleOptionsQuerySchema);
    const ok = { date: '2099-03-09', slotId: SLOT };
    it('accepts the minimum, and every optional field', () => {
        expect(body(ok)).toBe(true);
        expect(body({ ...ok, reason: 'x', notifyCustomer: false, removeBlockIds: [ID] })).toBe(true);
    });
    it.each([
        ['no date', { slotId: SLOT }], ['no slot', { date: '2099-03-09' }], ['a timestamp', { ...ok, date: '2099-03-09T00:00:00Z' }],
        ['a slot that is not an id', { ...ok, slotId: 'x' }], ['a reason over 200 characters', { ...ok, reason: 'x'.repeat(201) }],
        ['a block that is not an id', { ...ok, removeBlockIds: ['x'] }], ['more than 10 blocks', { ...ok, removeBlockIds: Array(11).fill(ID) }],
        ['an unknown field (such as a price)', { ...ok, grandTotal: 1 }], ['notifyCustomer as text', { ...ok, notifyCustomer: 'no' }],
    ])('refuses %s', (_label, value) => expect(body(value)).toBe(false));
    it('the options query takes a date and nothing else', () => {
        expect(query({})).toBe(true);
        expect(query({ date: '2099-03-09' })).toBe(true);
        expect(query({ other: '1' })).toBe(false);
    });
});
