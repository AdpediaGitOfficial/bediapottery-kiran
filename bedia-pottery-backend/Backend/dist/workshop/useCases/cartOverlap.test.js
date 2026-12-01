"use strict";
/**
 * The cart follows the studio rules, so a session that could not be booked is
 * refused when it is added, not only at checkout: two regular workshops at the same
 * time share the 12 seats; an event cannot share its time with anything, nor can
 * anything share with an event or the 30 minutes after it. Lines for the same
 * session (same workshop and slot) belong together, and gifts have no time.
 *
 * The repo is faked; the real cart logic runs.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose = require('mongoose');
const mockId = (n) => new mongoose.Types.ObjectId(String(n).padStart(24, '0'));
const mockStore = { workshops: {}, cart: null };
jest.mock('../../careers/repos/careerRepo', () => ({}));
jest.mock('../../careers/repos/jobApplicationRepo', () => ({}));
jest.mock('../../category/repos/categoryRepo', () => ({}));
jest.mock('../../services/workshopBookingMailService', () => ({}));
jest.mock('./potteryTrackingUseCase', () => ({}));
jest.mock('../../config/stripe', () => ({ stripe: {} }));
jest.mock('../../studio/useCases/blockedTimeUseCase', () => ({
    assertSlotNotBlocked: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../repos/workshopRepo', () => ({
    getWorkshopByIdRepo: jest.fn(async (id) => mockStore.workshops[String(id)] || null),
    getCartByUserIdRepo: jest.fn(async () => mockStore.cart),
    createCartRepo: jest.fn(async (data) => {
        mockStore.cart = { ...data, save: jest.fn().mockResolvedValue(undefined) };
        return mockStore.cart;
    }),
}));
const workshopUseCase_1 = require("./workshopUseCase");
const WORKSHOP_KIDS = mockId(1);
const WORKSHOP_ADULTS = mockId(2);
const WORKSHOP_CORPORATE = mockId(3);
const OPTION = mockId(10);
const DATE = '2099-03-23';
const slotOf = (n, startTime, endTime) => ({ _id: mockId(n), startTime, endTime, capacity: 12 });
// Regular workshops share one grid; the corporate workshop has the event slots.
const KIDS_2PM = slotOf(100, '2:00 PM', '3:30 PM');
const KIDS_6PM = slotOf(101, '6:00 PM', '7:30 PM');
const KIDS_8PM = slotOf(102, '8:00 PM', '9:30 PM');
const ADULTS_6PM = slotOf(200, '6:00 PM', '7:30 PM'); // the same time, another workshop
const EVENT_1PM = slotOf(300, '1:00 PM', '3:00 PM');
const EVENT_330PM = slotOf(301, '3:30 PM', '5:30 PM');
const EVENT_6PM = slotOf(302, '6:00 PM', '8:00 PM');
const workshop = (id, slots) => ({
    _id: id,
    isActive: true,
    nonAvailabilityDays: [],
    nonAvailabilityDates: [],
    defaultSlots: slots,
    options: [{ _id: OPTION, title: 'Air-Dry Clay', price: 249, currency: 'AED' }],
});
const addRequest = (workshopId, slot, overrides = {}) => ({
    userId: 'u1',
    workshopId: String(workshopId),
    bookingDate: DATE,
    slotId: String(slot._id),
    optionId: String(OPTION),
    bookingType: 'pottery',
    people: 1,
    ...overrides,
});
const addEvent = (slot, overrides = {}) => addRequest(WORKSHOP_CORPORATE, slot, { bookingType: 'events', people: 14, ...overrides });
const cartLine = (workshopId, slot, overrides = {}) => ({
    workshopId,
    slotId: slot._id,
    bookingDate: DATE,
    optionId: OPTION,
    bookingType: 'pottery',
    people: 1,
    price: 249,
    subtotal: 249,
    ...overrides,
});
const eventLine = (slot) => cartLine(WORKSHOP_CORPORATE, slot, { bookingType: 'events', people: 14 });
const withCart = (...items) => {
    mockStore.cart = { userId: 'u1', items, save: jest.fn().mockResolvedValue(undefined) };
};
beforeEach(() => {
    jest.clearAllMocks();
    mockStore.workshops = {
        [String(WORKSHOP_KIDS)]: workshop(WORKSHOP_KIDS, [KIDS_2PM, KIDS_6PM, KIDS_8PM]),
        [String(WORKSHOP_ADULTS)]: workshop(WORKSHOP_ADULTS, [ADULTS_6PM]),
        [String(WORKSHOP_CORPORATE)]: workshop(WORKSHOP_CORPORATE, [EVENT_1PM, EVENT_330PM, EVENT_6PM]),
    };
    mockStore.cart = null;
});
describe('regular workshops at the same time share the 12 seats', () => {
    it('are accepted together when they fit', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM, { people: 5 }));
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_ADULTS, ADULTS_6PM, { people: 7 }));
        expect(mockStore.cart.items).toHaveLength(2);
        expect(mockStore.cart.save).toHaveBeenCalled();
    });
    it('the second is refused when together they would be more than 12', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM, { people: 5 }));
        await expect((0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_ADULTS, ADULTS_6PM, { people: 8 }))).rejects.toMatchObject({
            message: workshopUseCase_1.CART_OVERLAP_MESSAGE,
        });
        expect(mockStore.cart.items).toHaveLength(1);
        expect(mockStore.cart.save).not.toHaveBeenCalled();
    });
    it('different times on the same day are accepted', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM, { people: 12 }));
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_2PM, { people: 12 }));
        expect(mockStore.cart.items).toHaveLength(2);
    });
});
describe('an event cannot share its time', () => {
    it('is refused when the cart already has a class at an overlapping time', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM));
        await expect((0, workshopUseCase_1.addToCartUseCase)(addEvent(EVENT_6PM))).rejects.toMatchObject({
            message: workshopUseCase_1.CART_OVERLAP_MESSAGE,
        });
        expect(mockStore.cart.save).not.toHaveBeenCalled();
    });
    it('a class is refused when the cart already has an event at that time', async () => {
        withCart(eventLine(EVENT_6PM));
        await expect((0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_6PM))).rejects.toMatchObject({
            message: workshopUseCase_1.CART_OVERLAP_MESSAGE,
        });
    });
    it('the 8:00 PM class is refused after a 6:00-8:00 PM event: it starts inside the 30-minute gap', async () => {
        withCart(eventLine(EVENT_6PM));
        await expect((0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_8PM))).rejects.toMatchObject({
            message: workshopUseCase_1.CART_OVERLAP_MESSAGE,
        });
    });
    it('a class may start exactly 30 minutes after an event ends', async () => {
        withCart(eventLine(EVENT_330PM)); // ends 5:30, the gap runs to 6:00
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_6PM));
        expect(mockStore.cart.items).toHaveLength(2);
    });
    it('an event may start exactly when a class ends (no gap before an event)', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_2PM)); // ends 3:30
        await (0, workshopUseCase_1.addToCartUseCase)(addEvent(EVENT_330PM));
        expect(mockStore.cart.items).toHaveLength(2);
    });
    it('events may follow each other 30 minutes apart', async () => {
        withCart(eventLine(EVENT_1PM)); // ends 3:00, the gap runs to 3:30
        await (0, workshopUseCase_1.addToCartUseCase)(addEvent(EVENT_330PM));
        expect(mockStore.cart.items).toHaveLength(2);
    });
});
describe('what is always accepted', () => {
    it('a booking on a different day', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM, { people: 12 }));
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_ADULTS, ADULTS_6PM, { bookingDate: '2099-03-24', people: 12 }));
        expect(mockStore.cart.items).toHaveLength(2);
    });
    it('the same session (same workshop and slot), as lines of one booking', async () => {
        withCart(cartLine(WORKSHOP_KIDS, KIDS_6PM));
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_6PM, { people: 2 }));
        expect(mockStore.cart.save).toHaveBeenCalled();
    });
    it('a session into an empty cart', async () => {
        await (0, workshopUseCase_1.addToCartUseCase)(addRequest(WORKSHOP_KIDS, KIDS_6PM));
        expect(mockStore.cart.items).toHaveLength(1);
    });
    it('a booking next to a gift line, which has no time', async () => {
        withCart({
            workshopId: WORKSHOP_KIDS,
            bookingType: 'gift',
            optionId: OPTION,
            people: 1,
            price: 249,
            subtotal: 249,
        });
        await (0, workshopUseCase_1.addToCartUseCase)(addEvent(EVENT_6PM));
        expect(mockStore.cart.items).toHaveLength(2);
    });
});
