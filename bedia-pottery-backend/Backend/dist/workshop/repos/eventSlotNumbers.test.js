"use strict";
/**
 * The number under a time slot on an event page. It used to be 25 minus whatever
 * was booked in overlapping slots of any workshop (25, 19, 9 ...). It must be 25
 * when the slot is free and unavailable (0) once anything is booked in it.
 *
 * Only the database models are mocked; the real capacity and availability
 * functions run.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockAggregate = jest.fn();
const mockWorkshopFind = jest.fn();
jest.mock('../models/workshopBookingModel', () => ({ __esModule: true, default: { aggregate: (...a) => mockAggregate(...a) } }));
jest.mock('../models/workshopModel', () => ({
    __esModule: true,
    default: { find: (...a) => mockWorkshopFind(...a), findOne: (...a) => mockWorkshopFind.mock.results[0]?.value },
}));
jest.mock('../../studio/repos/blockedTimeRepo', () => ({ findBlockForSlot: jest.fn().mockResolvedValue(null) }));
const repo = require('./workshopRepo');
const mongoose = require('mongoose');
const slot = { _id: new mongoose.Types.ObjectId(), startTime: '10:30 AM', endTime: '12:30 PM', capacity: 25 };
const request = { bookingDate: '2026-12-07', startTime: slot.startTime, endTime: slot.endTime, bookingType: 'events' };
const withBookedPeople = (people) => {
    mockWorkshopFind.mockResolvedValue([{ defaultSlots: [slot] }]);
    mockAggregate.mockResolvedValue(people > 0 ? [{ _id: null, bookedCount: people }] : []);
};
beforeEach(() => jest.clearAllMocks());
describe('the available-slots number on an event page', () => {
    it('is 25 when nothing is booked in the time window', async () => {
        withBookedPeople(0);
        const result = await repo.fetchPotteryWorkshopCapacity(request);
        expect(result.remainingCapacity).toBe(25);
        expect(result.totalCapacity).toBe(25);
    });
    it('is never a part-room number: any booking in the window makes it unavailable', async () => {
        for (const booked of [1, 3, 6, 12, 14, 25]) {
            withBookedPeople(booked);
            const result = await repo.fetchPotteryWorkshopCapacity(request);
            expect(result.remainingCapacity).toBe(0);
        }
    });
    it('ordinary workshops are unchanged: 12 seats, minus what is booked', async () => {
        withBookedPeople(0);
        expect((await repo.fetchPotteryWorkshopCapacity({ ...request, bookingType: undefined })).remainingCapacity).toBe(12);
        withBookedPeople(5);
        expect((await repo.fetchPotteryWorkshopCapacity({ ...request, bookingType: 'pottery' })).remainingCapacity).toBe(7);
    });
});
