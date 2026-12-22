"use strict";
/**
 * The dashboard's bookings list can be narrowed to gift vouchers that were redeemed
 * (GET /workshop/bookings/all?giftStatus=redeemed). Only known words reach the
 * database query, and only as plain strings.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockFind = jest.fn();
const mockCount = jest.fn();
jest.mock('../models/workshopBookingModel', () => ({
    __esModule: true,
    default: {
        find: (...args) => {
            mockFind(...args);
            const chain = { sort: () => chain, limit: () => chain, skip: () => chain, lean: async () => [] };
            return chain;
        },
        countDocuments: async (query) => {
            mockCount(query);
            return 0;
        },
    },
}));
jest.mock('../models/workshopModel', () => ({ __esModule: true, default: {} }));
jest.mock('../models/workshopOrders', () => ({ __esModule: true, default: {} }));
jest.mock('../models/cartModel', () => ({ __esModule: true, default: {} }));
const { getAllWorkshopBookings } = require('./workshopRepo');
const queryFor = async (filters) => {
    mockFind.mockClear();
    await getAllWorkshopBookings(filters, 10, 1);
    return mockFind.mock.calls[0][0];
};
describe('bookings list: gift filters', () => {
    it('adds nothing when no gift filter is given', async () => {
        const query = await queryFor({});
        expect(query).toEqual({ isDeleted: false });
    });
    it('lists redeemed gift bookings', async () => {
        const query = await queryFor({ bookingType: 'gift', giftStatus: 'redeemed' });
        expect(query).toMatchObject({ isDeleted: false, bookingType: 'gift', giftStatus: 'redeemed' });
    });
    it('accepts each known gift status', async () => {
        for (const status of ['pending', 'completed', 'redeemed']) {
            expect((await queryFor({ giftStatus: status })).giftStatus).toBe(status);
        }
    });
    it('ignores unknown words and anything that is not a plain string', async () => {
        const query = await queryFor({ giftStatus: { $ne: null }, bookingType: ['gift', 'x'] });
        expect(query).toEqual({ isDeleted: false });
        expect(await queryFor({ giftStatus: 'All', bookingType: 'normal' })).toEqual({ isDeleted: false });
    });
    it('still combines with the existing filters', async () => {
        const query = await queryFor({ giftStatus: 'redeemed', paymentStatus: 'paid', bookingStatus: 'confirmed' });
        expect(query).toMatchObject({ giftStatus: 'redeemed', paymentStatus: 'paid', bookingStatus: 'confirmed' });
    });
});
