"use strict";
/**
 * A pending booking keeps its seats while its hold is running, so a second
 * visitor cannot reserve the same seats during the first one's payment. Once the
 * hold ends (or the booking is deleted) the seats are free again.
 *
 * The models are stubbed; what is checked is the query the repo sends.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockSlotId = '6a8d776872270315b88c5dde';
const mockSlot = {
    _id: mockSlotId,
    startTime: '10:30 AM',
    endTime: '12:00 PM',
    capacity: 12,
};
const mockWorkshop = { _id: 'w1', defaultSlots: [mockSlot], nonAvailabilityDates: [], nonAvailabilityDays: [] };
let mockBookings = [];
jest.mock('../models/workshopModel', () => ({
    __esModule: true,
    default: {
        findOne: jest.fn(async () => mockWorkshop),
        find: jest.fn(() => ({ select: () => ({ lean: async () => [mockWorkshop] }) })),
    },
}));
jest.mock('../models/workshopBookingModel', () => ({
    __esModule: true,
    default: {
        find: jest.fn(() => ({ select: () => ({ lean: async () => mockBookings }) })),
        updateMany: jest.fn(async () => ({})),
        updateOne: jest.fn(async () => ({})),
        findOneAndUpdate: jest.fn(async () => ({})),
    },
}));
jest.mock('../models/workshopOrders', () => ({
    __esModule: true,
    default: { findOneAndUpdate: jest.fn(), updateOne: jest.fn(async () => ({})) },
}));
jest.mock('../models/cartModel', () => ({ __esModule: true, default: {} }));
jest.mock('../../category/models/categoryModel', () => ({ __esModule: true, default: {} }));
jest.mock('../../studio/repos/blockedTimeRepo', () => ({ findBlockForSlot: jest.fn(async () => null) }));
const workshopRepo_1 = require("./workshopRepo");
const bookingModel = require('../models/workshopBookingModel').default;
const orderModel = require('../models/workshopOrders').default;
describe('seat holds', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockBookings = [];
    });
    it('counts confirmed bookings and unexpired pending holds, nothing else', () => {
        const now = new Date('2099-01-01T10:00:00Z');
        const match = (0, workshopRepo_1.seatHoldMatch)(now);
        expect(match.$or).toEqual([
            { bookingStatus: { $in: ['confirmed', 'paid'] } },
            { bookingStatus: 'pending', paymentStatus: 'pending', holdExpiresAt: { $gt: now } },
        ]);
    });
    it('the bookings that hold the studio on a date include pending holds', async () => {
        await (0, workshopRepo_1.getStudioBookingsOnDate)('2099-03-02');
        const query = bookingModel.find.mock.calls[0][0];
        expect(query.bookingDate).toBe('2099-03-02');
        expect(query.$or).toHaveLength(2);
        expect(query.$or[1].holdExpiresAt.$gt).toBeInstanceOf(Date);
        expect(query.isDeleted).toBe(false);
    });
    it('each booking comes back with its slot times and type, so the studio rules can use it', async () => {
        mockBookings = [{ _id: 'b1', bookingType: 'pottery', totalPeople: 4, slotId: mockSlotId }];
        const bookings = await (0, workshopRepo_1.getStudioBookingsOnDate)('2099-03-02');
        expect(bookings).toEqual([
            { id: 'b1', type: 'pottery', people: 4, slot: { startTime: '10:30 AM', endTime: '12:00 PM' } },
        ]);
    });
    it('the race check leaves out the booking that is checking, so it is not blocked by itself', async () => {
        const own = { _id: '6a8d776872270315b88c5f10', bookingType: 'events', totalPeople: 14, slotId: mockSlotId };
        mockBookings = [own];
        const lost = await (0, workshopRepo_1.studioBookingLostRace)({
            bookingDate: '2099-03-02',
            slot: { startTime: '10:30 AM', endTime: '12:30 PM' },
            booking: { _id: own._id, bookingType: 'events', totalPeople: 14 },
        });
        expect(lost).toBe(false);
    });
    it('the hold lasts 30 minutes, the length of a Stripe Checkout session', () => {
        const from = Date.UTC(2099, 0, 1, 10, 0, 0);
        expect((0, workshopRepo_1.seatHoldExpiry)(from).getTime() - from).toBe(30 * 60 * 1000);
    });
    it('discarding a checkout never touches anything already paid', async () => {
        await (0, workshopRepo_1.discardPendingCheckoutRepo)({ bookingIds: ['b1'], orderId: 'o1' });
        expect(bookingModel.updateMany.mock.calls[0][0].paymentStatus).toEqual({ $ne: 'paid' });
        expect(orderModel.updateOne.mock.calls[0][0].paymentStatus).toEqual({ $ne: 'paid' });
    });
    it('a gift voucher can only be claimed once: paid, unredeemed, right code', async () => {
        await (0, workshopRepo_1.claimGiftVoucherRepo)('b1', 'BPAB12CD');
        const [filter, update] = bookingModel.findOneAndUpdate.mock.calls[0];
        expect(filter).toEqual({
            _id: 'b1',
            'giftDetails.voucherCode': 'BPAB12CD',
            bookingType: 'gift',
            isDeleted: false,
            paymentStatus: 'paid',
            giftStatus: { $ne: 'redeemed' },
        });
        expect(update.$set.giftStatus).toBe('redeemed');
        expect(update.$set.redeemedAt).toBeInstanceOf(Date);
    });
    it('a released claim makes the voucher usable again', async () => {
        await (0, workshopRepo_1.releaseGiftVoucherClaimRepo)('b1');
        const [filter, update] = bookingModel.updateOne.mock.calls[0];
        expect(filter).toEqual({ _id: 'b1' });
        expect(update.$set.giftStatus).toBe('completed');
        expect(update.$unset).toEqual({ redeemedAt: 1, redeemedBookingId: 1 });
    });
    it('marks an order paid only when it is not paid already', async () => {
        await (0, workshopRepo_1.markOrderPaidIfPendingRepo)('o1', 'pi_1');
        expect(orderModel.findOneAndUpdate.mock.calls[0][0]).toEqual({
            _id: 'o1',
            paymentStatus: { $ne: 'paid' },
        });
    });
});
