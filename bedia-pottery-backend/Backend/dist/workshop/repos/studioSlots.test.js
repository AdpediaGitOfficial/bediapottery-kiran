"use strict";
/**
 * The numbers and answers the website gets for a time slot, by the studio rules,
 * through the real repository code (only the database models are stubbed):
 *   - regular workshops (Kids, Adults, Family) share 12 seats in total;
 *   - a private event needs the time completely free, then has 25;
 *   - an event blocks regular workshops only during it (a class may start the moment it ends);
 *     two events keep 30 minutes between them;
 *   - the lunch break (12:00-1:00 PM) cannot be booked.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockIds = {
    kids: '6a8d776872270315b88c5001',
    adults: '6a8d776872270315b88c5002',
    corporate: '6a8d776872270315b88c5003',
};
const mockSlot = (id, startTime, endTime) => ({ _id: id, startTime, endTime, capacity: 12 });
// Regular workshops share one grid, every workshop has its own slot ids.
const mockKidsSlots = {
    '10:30': mockSlot('aaaaaaaaaaaaaaaaaaaa0001', '10:30 AM', '12:00 PM'),
    '2:00': mockSlot('aaaaaaaaaaaaaaaaaaaa0002', '2:00 PM', '3:30 PM'),
    '4:00': mockSlot('aaaaaaaaaaaaaaaaaaaa0003', '4:00 PM', '5:30 PM'),
    '6:00': mockSlot('aaaaaaaaaaaaaaaaaaaa0004', '6:00 PM', '7:30 PM'),
    '8:00': mockSlot('aaaaaaaaaaaaaaaaaaaa0005', '8:00 PM', '9:30 PM'),
    lunch: mockSlot('aaaaaaaaaaaaaaaaaaaa0006', '12:00 PM', '1:30 PM'),
};
const mockAdultsSlots = {
    '8:00': mockSlot('bbbbbbbbbbbbbbbbbbbb0005', '8:00 PM', '9:30 PM'),
};
const mockCorporateSlots = {
    '10:30': mockSlot('cccccccccccccccccccc0001', '10:30 AM', '12:30 PM'),
    '1:00': mockSlot('cccccccccccccccccccc0002', '1:00 PM', '3:00 PM'),
    '3:30': mockSlot('cccccccccccccccccccc0003', '3:30 PM', '5:30 PM'),
    '6:00': mockSlot('cccccccccccccccccccc0004', '6:00 PM', '8:00 PM'),
};
// An event workshop whose hours the studio set itself (as in the dashboard).
const mockLongEventSlots = {
    day: mockSlot('dddddddddddddddddddd0001', '10:30 AM', '4:30 PM'),
    evening: mockSlot('dddddddddddddddddddd0002', '5:00 PM', '11:30 PM'),
};
const mockWorkshops = [
    { _id: '6a8d776872270315b88c5004', defaultSlots: Object.values(mockLongEventSlots), nonAvailabilityDates: [], nonAvailabilityDays: [] },
    { _id: mockIds.kids, defaultSlots: Object.values(mockKidsSlots), nonAvailabilityDates: [], nonAvailabilityDays: [] },
    { _id: mockIds.adults, defaultSlots: Object.values(mockAdultsSlots), nonAvailabilityDates: [], nonAvailabilityDays: [] },
    { _id: mockIds.corporate, defaultSlots: Object.values(mockCorporateSlots), nonAvailabilityDates: [], nonAvailabilityDays: [] },
];
let mockBookings = [];
jest.mock('../models/workshopModel', () => ({
    __esModule: true,
    default: {
        findOne: jest.fn(async (query) => mockWorkshops.find((w) => String(w._id) === String(query._id))),
        find: jest.fn(() => ({ select: () => ({ lean: async () => mockWorkshops }) })),
    },
}));
jest.mock('../models/workshopBookingModel', () => ({
    __esModule: true,
    default: { find: jest.fn(() => ({ select: () => ({ lean: async () => mockBookings }) })) },
}));
jest.mock('../models/workshopOrders', () => ({ __esModule: true, default: {} }));
jest.mock('../models/cartModel', () => ({ __esModule: true, default: {} }));
jest.mock('../../category/models/categoryModel', () => ({ __esModule: true, default: {} }));
jest.mock('../../studio/repos/blockedTimeRepo', () => ({ findBlockForSlot: jest.fn(async () => null) }));
const repo = require("./workshopRepo");
const slotCapacity_1 = require("../../utils/slotCapacity");
const studioRules_1 = require("../../utils/studioRules");
const workshopModel = require('../models/workshopModel').default;
const DATE = '2099-03-02';
let nextId = 1;
const booked = (bookingType, totalPeople, slot) => {
    mockBookings.push({ _id: String(nextId++).padStart(24, '0'), bookingType, totalPeople, slotId: slot._id });
};
const shown = async (slot, bookingType) => (await repo.fetchPotteryWorkshopCapacity({ bookingDate: DATE, startTime: slot.startTime, endTime: slot.endTime, bookingType })).remainingCapacity;
const availability = (workshopId, slot, guests, bookingType) => repo.fetchPotteryWorkshopAvailability({ workshopId, bookingDate: DATE, slotId: slot._id, guests, bookingType });
beforeEach(() => {
    jest.clearAllMocks();
    mockBookings = [];
});
describe('regular workshops share one pool of 12 (the number under the time slot)', () => {
    it('an empty slot shows 12', async () => {
        expect(await shown(mockKidsSlots['8:00'], 'pottery')).toBe(12);
    });
    it('Kids 5, then Adults 3, then Family 4: 7, then 4, then full, in every category', async () => {
        booked('pottery', 5, mockKidsSlots['8:00']); // Kids
        expect(await shown(mockKidsSlots['8:00'], 'pottery')).toBe(7);
        expect(await shown(mockAdultsSlots['8:00'], undefined)).toBe(7); // another workshop, same time
        booked('normal', 3, mockAdultsSlots['8:00']); // Adults
        expect(await shown(mockKidsSlots['8:00'], 'pottery')).toBe(4);
        booked('pottery', 4, mockKidsSlots['8:00']); // Family
        expect(await shown(mockKidsSlots['8:00'], 'pottery')).toBe(0);
        expect(await shown(mockAdultsSlots['8:00'], 'normal')).toBe(0);
    });
    it('a slot later in the day is not affected', async () => {
        booked('pottery', 12, mockKidsSlots['4:00']);
        expect(await shown(mockKidsSlots['6:00'], 'pottery')).toBe(12);
    });
    it('2 booked leaves 10: 10 more may book, 11 may not, and the reason says how many are left', async () => {
        booked('pottery', 2, mockKidsSlots['8:00']);
        expect(await availability(mockIds.kids, mockKidsSlots['8:00'], 10, 'pottery')).toMatchObject({ available: true, remainingCapacity: 10 });
        expect(await availability(mockIds.kids, mockKidsSlots['8:00'], 11, 'pottery')).toMatchObject({
            available: false,
            reason: 'Only 10 seats remaining',
        });
    });
    it('the old legacy near-full rule is gone: with 9 booked, 3 more may still book', async () => {
        booked('pottery', 9, mockKidsSlots['8:00']);
        const result = await repo.fetchWorkshopAvailability({
            workshopId: mockIds.kids,
            bookingDate: DATE,
            slotId: mockKidsSlots['8:00']._id,
            guests: 3,
            bookingType: 'pottery',
        });
        expect(result).toMatchObject({ available: true, availableCount: 3 });
    });
    it('bookings of a switched-off workshop still take their seats', async () => {
        await shown(mockKidsSlots['8:00'], 'pottery');
        // the loader asks for every workshop that is not deleted, active or not
        expect(workshopModel.find).toHaveBeenCalledWith({ isDeleted: false });
    });
});
describe('private events', () => {
    it('a free event slot shows 25', async () => {
        expect(await shown(mockCorporateSlots['6:00'], 'events')).toBe(25);
        expect(await availability(mockIds.corporate, mockCorporateSlots['6:00'], 14, 'events')).toMatchObject({
            available: true,
            totalCapacity: 25,
            remainingCapacity: 25,
        });
    });
    it('any booking at all in the same time makes the event unavailable', async () => {
        booked('pottery', 1, mockKidsSlots['6:00']);
        expect(await shown(mockCorporateSlots['6:00'], 'events')).toBe(0);
        expect(await availability(mockIds.corporate, mockCorporateSlots['6:00'], 14, 'events')).toMatchObject({
            available: false,
            reason: slotCapacity_1.EVENT_SLOT_NOT_EXCLUSIVE_REASON,
        });
    });
    it('an 8:00 PM class already booked does not block the 6:00-8:00 PM event (no gap after an event)', async () => {
        booked('pottery', 2, mockKidsSlots['8:00']);
        expect(await shown(mockCorporateSlots['6:00'], 'events')).toBe(25);
    });
    it('a booked event blocks the classes in its time, but not the one that starts when it ends', async () => {
        booked('events', 14, mockCorporateSlots['6:00']);
        expect(await shown(mockKidsSlots['6:00'], 'pottery')).toBe(0); // during
        expect(await shown(mockKidsSlots['8:00'], 'pottery')).toBe(12); // starts exactly when the event ends
        expect(await shown(mockKidsSlots['4:00'], 'pottery')).toBe(12); // before it: fine
        expect(await availability(mockIds.kids, mockKidsSlots['6:00'], 1, 'pottery')).toMatchObject({
            available: false,
            reason: slotCapacity_1.SLOT_UNAVAILABLE_REASON,
        });
    });
    it('the next event can start exactly 30 minutes after one ends', async () => {
        booked('events', 14, mockCorporateSlots['1:00']);
        expect(await shown(mockCorporateSlots['3:30'], 'events')).toBe(25);
        expect(await shown(mockCorporateSlots['1:00'], 'events')).toBe(0);
    });
});
describe('lunch break and slots that cannot be real', () => {
    it('a regular slot that runs through 12:00-1:00 PM cannot be booked', async () => {
        expect(await shown(mockKidsSlots.lunch, 'pottery')).toBe(0);
        expect(await availability(mockIds.kids, mockKidsSlots.lunch, 2, 'pottery')).toMatchObject({
            available: false,
            reason: studioRules_1.LUNCH_REASON,
        });
    });
    it('the 10:30 AM class and the 10:30 AM-12:30 PM event are fine', async () => {
        expect(await shown(mockKidsSlots['10:30'], 'pottery')).toBe(12);
        expect(await shown(mockCorporateSlots['10:30'], 'events')).toBe(25);
    });
});
describe('events with the hours the studio set (10:30 AM-4:30 PM and 5:00 PM-11:30 PM)', () => {
    it('both are available on an empty day, even though the first runs through lunch', async () => {
        expect(await shown(mockLongEventSlots.day, 'events')).toBe(25);
        expect(await shown(mockLongEventSlots.evening, 'events')).toBe(25);
        expect(await availability('6a8d776872270315b88c5004', mockLongEventSlots.day, 14, 'events')).toMatchObject({
            available: true,
            remainingCapacity: 25,
        });
    });
    it('a class inside the long event blocks it, but not the evening event (30 minutes apart)', async () => {
        booked('pottery', 3, mockKidsSlots['2:00']);
        expect(await shown(mockLongEventSlots.day, 'events')).toBe(0);
        expect(await shown(mockLongEventSlots.evening, 'events')).toBe(25);
    });
    it('a booked long event blocks the classes during it, and leaves the evening ones', async () => {
        booked('events', 14, mockLongEventSlots.day);
        expect(await shown(mockKidsSlots['10:30'], 'pottery')).toBe(0);
        expect(await shown(mockKidsSlots['2:00'], 'pottery')).toBe(0);
        expect(await shown(mockKidsSlots['4:00'], 'pottery')).toBe(0);
        expect(await shown(mockKidsSlots['6:00'], 'pottery')).toBe(12);
        expect(await shown(mockLongEventSlots.evening, 'events')).toBe(25);
    });
    it('regular workshops still cannot run through lunch', async () => {
        expect(await shown(mockKidsSlots.lunch, 'pottery')).toBe(0);
    });
});
describe('moving a booking: its own seats do not count against where it is going', () => {
    const slot = mockKidsSlots['8:00'];
    const evaluate = (bookingType, guests, excludeBookingId) => repo.evaluateStudioSlot({ bookingDate: DATE, slot, bookingType, guests, excludeBookingId });
    it('a full slot is still full for everyone else, but not for the booking that is already in it', async () => {
        booked('pottery', 12, slot);
        const own = mockBookings[0]._id;
        expect(await evaluate('pottery', 12)).toMatchObject({ available: false });
        expect(await evaluate('pottery', 12, own)).toMatchObject({ available: true, remaining: 12 });
    });
    it('other bookings still count when one is left out', async () => {
        booked('pottery', 5, slot);
        booked('pottery', 4, slot);
        const own = mockBookings[0]._id;
        expect(await evaluate('pottery', 8, own)).toMatchObject({ available: true, remaining: 8 });
        expect(await evaluate('pottery', 9, own)).toMatchObject({ available: false, reason: 'Only 8 seats remaining' });
    });
    it('an event that moves is not blocked by its own earlier booking, but is by another', async () => {
        booked('events', 14, mockCorporateSlots['1:00']);
        const own = mockBookings[0]._id;
        expect(await repo.evaluateStudioSlot({ bookingDate: DATE, slot: mockCorporateSlots['1:00'], bookingType: 'events', guests: 14, excludeBookingId: own })).toMatchObject({ available: true });
        booked('pottery', 2, mockCorporateSlots['1:00']);
        expect(await repo.evaluateStudioSlot({ bookingDate: DATE, slot: mockCorporateSlots['1:00'], bookingType: 'events', guests: 14, excludeBookingId: own })).toMatchObject({ available: false });
    });
    it('leaving nobody out counts everything, as before', async () => {
        booked('pottery', 12, slot);
        expect(await evaluate('pottery', 1, undefined)).toMatchObject({ available: false });
    });
});
