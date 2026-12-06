"use strict";
/**
 * Moving a paid booking. The repositories and the mail are mocked; the rules,
 * the order of the checks and what is (not) written are asserted directly.
 */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('../repos/workshopRepo', () => ({
    getBookingForRescheduleRepo: jest.fn(),
    getWorkshopByIdRepo: jest.fn(),
    evaluateStudioSlot: jest.fn(),
    moveBookingRepo: jest.fn(),
    undoMoveBookingRepo: jest.fn(),
    updateOrderItemSlotRepo: jest.fn(),
}));
jest.mock('../../studio/repos/blockedTimeRepo', () => ({
    findBlockForSlot: jest.fn(),
    fetchBlockedTimesForDate: jest.fn(),
    deleteBlockedTimeById: jest.fn(),
}));
jest.mock('../../services/potteryTrackingMailService', () => ({ sendRescheduleMail: jest.fn() }));

const repo = require('../repos/workshopRepo');
const blocksRepo = require('../../studio/repos/blockedTimeRepo');
const mail = require('../../services/potteryTrackingMailService');
const { rescheduleBookingUseCase, getRescheduleOptionsUseCase } = require('./rescheduleBookingUseCase');
const { REASONS } = require('../../utils/rescheduleRules');

const NOW = Date.parse('2099-01-01T06:00:00Z');
const IDS = {
    booking: '6a8d776872270315b88c5001', workshop: '6a8d776872270315b88c5002',
    slotA: '6a8d776872270315b88c50a1', slotB: '6a8d776872270315b88c50a2', slotC: '6a8d776872270315b88c50a3',
    purchase: '6a8d776872270315b88c5009', block1: '6a8d776872270315b88c50b1', block2: '6a8d776872270315b88c50b2',
};
const OLD_DATE = '2099-03-02';
const NEW_DATE = '2099-03-09';

const slots = [
    { _id: IDS.slotA, label: 'Morning', startTime: '10:30 AM', endTime: '12:00 PM' },
    { _id: IDS.slotB, label: 'Afternoon', startTime: '2:00 PM', endTime: '3:30 PM' },
    { _id: IDS.slotC, label: 'Evening', startTime: '6:00 PM', endTime: '7:30 PM' },
];
const makeBooking = (over = {}) => ({
    _id: IDS.booking, workshopId: IDS.workshop, bookingType: 'pottery', paymentStatus: 'paid', bookingStatus: 'confirmed',
    bookingDate: OLD_DATE, slotId: IDS.slotA, startTime: '10:30 AM', endTime: '12:00 PM', totalPeople: 4,
    bookingNumber: 'WB-1', customer: { firstName: 'Sonia', lastName: 'K', email: 'sonia@example.com' }, isDeleted: false, ...over,
});
const makeWorkshop = (over = {}) => ({ _id: IDS.workshop, title: 'Adults Pottery', isActive: true, isDeleted: false, defaultSlots: slots, nonAvailabilityDates: [], nonAvailabilityDays: [], ...over });

const move = (over = {}) => rescheduleBookingUseCase({ bookingId: IDS.booking, date: NEW_DATE, slotId: IDS.slotB, now: NOW, adminId: 'admin@bediapottery.ae', ...over });
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rejects = async (promise, status, message) => {
    const pattern = typeof message === 'string' ? new RegExp(escapeRegex(message)) : message;
    await expect(promise).rejects.toMatchObject({ statusCode: status, message: expect.stringMatching(pattern) });
};
const nothingWritten = () => {
    expect(repo.moveBookingRepo).not.toHaveBeenCalled();
    expect(repo.updateOrderItemSlotRepo).not.toHaveBeenCalled();
    expect(mail.sendRescheduleMail).not.toHaveBeenCalled();
    expect(blocksRepo.deleteBlockedTimeById).not.toHaveBeenCalled();
};

beforeEach(() => {
    jest.resetAllMocks();
    repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking());
    repo.getWorkshopByIdRepo.mockResolvedValue(makeWorkshop());
    repo.evaluateStudioSlot.mockResolvedValue({ available: true, remaining: 12, capacity: 12, booked: 0, reason: null });
    repo.moveBookingRepo.mockImplementation(async (booking, target) => ({ ...booking, ...target }));
    repo.undoMoveBookingRepo.mockResolvedValue({});
    repo.updateOrderItemSlotRepo.mockResolvedValue({});
    blocksRepo.findBlockForSlot.mockResolvedValue(null);
    blocksRepo.fetchBlockedTimesForDate.mockResolvedValue([]);
    blocksRepo.deleteBlockedTimeById.mockResolvedValue({});
    mail.sendRescheduleMail.mockResolvedValue(true);
});

describe('moving a booking — the good path', () => {
    it('moves it, records the history, updates the order and emails the customer', async () => {
        const result = await move({ reason: '  Customer asked  ' });
        expect(repo.moveBookingRepo).toHaveBeenCalledTimes(1);
        const [original, target, entry] = repo.moveBookingRepo.mock.calls[0];
        expect(original.bookingDate).toBe(OLD_DATE);
        expect(target).toEqual({ bookingDate: NEW_DATE, slotId: slots[1]._id, startTime: '2:00 PM', endTime: '3:30 PM' });
        expect(entry).toMatchObject({
            from: { bookingDate: OLD_DATE, slotId: IDS.slotA, startTime: '10:30 AM', endTime: '12:00 PM' },
            to: { bookingDate: NEW_DATE, startTime: '2:00 PM' },
            by: 'admin@bediapottery.ae',
            reason: 'Customer asked',
        });
        expect(repo.updateOrderItemSlotRepo).toHaveBeenCalledWith(IDS.booking, target);
        expect(mail.sendRescheduleMail).toHaveBeenCalledWith(expect.objectContaining({
            workshopTitle: 'Adults Pottery',
            from: { date: OLD_DATE, startTime: '10:30 AM', endTime: '12:00 PM' },
            to: { date: NEW_DATE, startTime: '2:00 PM', endTime: '3:30 PM' },
        }));
        expect(result).toMatchObject({ bookingNumber: 'WB-1', emailSent: true, blocksRemoved: [], blocksNotRemoved: [] });
    });
    it('judges the new slot without counting the booking\'s own seats', async () => {
        await move();
        for (const [args] of repo.evaluateStudioSlot.mock.calls) {
            expect(args).toMatchObject({ bookingDate: NEW_DATE, bookingType: 'pottery', guests: 4, excludeBookingId: IDS.booking });
        }
    });
    it('counts again after the move, with the booking in place', async () => {
        await move();
        expect(repo.evaluateStudioSlot).toHaveBeenCalledTimes(2);
        expect(repo.moveBookingRepo.mock.invocationCallOrder[0]).toBeLessThan(repo.evaluateStudioSlot.mock.invocationCallOrder[1]);
    });
    it('moves an event to another event slot the same way', async () => {
        repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking({ bookingType: 'events', totalPeople: 18 }));
        await move();
        expect(repo.evaluateStudioSlot.mock.calls[0][0]).toMatchObject({ bookingType: 'events', guests: 18 });
        expect(repo.moveBookingRepo).toHaveBeenCalled();
    });
    it('moves to another slot on the same day', async () => {
        await move({ date: OLD_DATE, slotId: IDS.slotC });
        expect(repo.moveBookingRepo.mock.calls[0][1]).toMatchObject({ bookingDate: OLD_DATE, startTime: '6:00 PM' });
    });
    it('does not email when told not to', async () => {
        const result = await move({ notifyCustomer: false });
        expect(mail.sendRescheduleMail).not.toHaveBeenCalled();
        expect(result).toMatchObject({ emailSent: false, notifyCustomer: false });
    });
    it('keeps the move when the email fails, and says so', async () => {
        mail.sendRescheduleMail.mockResolvedValue(false);
        const result = await move();
        expect(result.emailSent).toBe(false);
        expect(repo.undoMoveBookingRepo).not.toHaveBeenCalled();
    });
    it('keeps the move when the email throws', async () => {
        mail.sendRescheduleMail.mockRejectedValue(new Error('smtp down'));
        expect((await move()).emailSent).toBe(false);
    });
    it('keeps the move when the order copy cannot be updated', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        repo.updateOrderItemSlotRepo.mockRejectedValue(new Error('db'));
        await expect(move()).resolves.toMatchObject({ bookingNumber: 'WB-1' });
    });
});

describe('moving a booking — what is refused, and nothing is written', () => {
    it.each([
        ['a main-site (normal) booking', { bookingType: 'normal' }, REASONS.otherApp],
        ['an unpaid booking', { paymentStatus: 'pending' }, REASONS.notPaid],
        ['a refunded booking', { paymentStatus: 'refunded' }, REASONS.cancelled],
        ['a cancelled booking', { bookingStatus: 'cancelled' }, REASONS.cancelled],
        ['a gift voucher with no date', { bookingType: 'gift', bookingDate: undefined, slotId: undefined }, REASONS.noDate],
        ['a completed booking', { bookingStatus: 'completed' }, REASONS.finished],
        ['a booking whose pieces are being tracked', { tracking: { status: 'firing' } }, REASONS.finished],
    ])('%s', async (_label, over, message) => {
        repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking(over));
        await rejects(move(), 400, message);
        nothingWritten();
    });
    it('a booking that does not exist', async () => {
        repo.getBookingForRescheduleRepo.mockResolvedValue(null);
        await rejects(move(), 404, /not found/i);
        nothingWritten();
    });
    it.each([['not an id', 'abc'], ['empty', '']])('a booking reference that is %s', async (_label, bookingId) => {
        await rejects(move({ bookingId }), 400, /Invalid booking/);
        nothingWritten();
    });
    it('a session that has already started', async () => {
        repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking({ bookingDate: '2000-01-01' }));
        await rejects(move(), 400, REASONS.finished);
        nothingWritten();
    });
    it('a switched-off workshop', async () => {
        repo.getWorkshopByIdRepo.mockResolvedValue(makeWorkshop({ isActive: false }));
        await rejects(move(), 400, REASONS.workshopOff);
        nothingWritten();
    });
    it('a deleted workshop', async () => {
        repo.getWorkshopByIdRepo.mockResolvedValue(null);
        await rejects(move(), 400, REASONS.workshopOff);
        nothingWritten();
    });
    it.each([['2099-02-30'], ['next week'], [''], [undefined], ['2099-03-09T10:00:00Z']])('the date %j', async (date) => {
        await rejects(move({ date }), 400, REASONS.badDate);
        nothingWritten();
    });
    it('a slot id that is not an id', async () => {
        await rejects(move({ slotId: 'nope' }), 400, /Invalid slot/);
        nothingWritten();
    });
    it('a slot that belongs to another workshop', async () => {
        await rejects(move({ slotId: '6a8d776872270315b88c50ff' }), 400, REASONS.noSlot);
        nothingWritten();
    });
    it('the date and slot it is already on', async () => {
        await rejects(move({ date: OLD_DATE, slotId: IDS.slotA }), 409, REASONS.sameSlot);
        nothingWritten();
    });
    it('a time that has already passed', async () => {
        await rejects(move({ date: '2098-12-31' }), 409, REASONS.past);
        nothingWritten();
    });
    it('a closed date', async () => {
        repo.getWorkshopByIdRepo.mockResolvedValue(makeWorkshop({ nonAvailabilityDates: [NEW_DATE] }));
        await rejects(move(), 409, /not available on this date/);
        nothingWritten();
    });
    it('a closed weekday', async () => {
        const weekday = new Date(NEW_DATE).toLocaleDateString('en-US', { weekday: 'long' });
        repo.getWorkshopByIdRepo.mockResolvedValue(makeWorkshop({ nonAvailabilityDays: [weekday] }));
        await rejects(move(), 409, new RegExp(`not available on ${weekday}`));
        nothingWritten();
    });
    it('a blocked time, without telling the customer-facing reason', async () => {
        blocksRepo.findBlockForSlot.mockResolvedValue({ reason: 'Private hire' });
        await rejects(move(), 409, /not available on the selected date/);
        expect(blocksRepo.findBlockForSlot).toHaveBeenCalledWith(NEW_DATE, { startTime: '2:00 PM', endTime: '3:30 PM' });
        nothingWritten();
    });
    it.each([
        ['no seats left', 'This time slot is not available'],
        ['the lunch break', "This time slot falls in the studio's lunch break (12:00 PM to 1:00 PM)."],
        ['an event already in that time', 'This time slot is unavailable. An event takes the whole slot.'],
        ['too few seats', 'Only 2 seats remaining'],
    ])('a slot with %s (the studio rules say no)', async (_label, reason) => {
        repo.evaluateStudioSlot.mockResolvedValue({ available: false, remaining: 0, reason });
        await rejects(move(), 409, new RegExp(reason.slice(0, 20).replace(/[()]/g, '.')));
        nothingWritten();
    });
});

describe('moving a gift session', () => {
    const session = (over = {}) => makeBooking({ bookingType: 'gift', redeemedFromBookingId: IDS.purchase, ...over });
    it('is allowed inside the voucher\'s validity', async () => {
        repo.getBookingForRescheduleRepo.mockImplementation(async (id) => String(id) === IDS.purchase
            ? { _id: IDS.purchase, giftValidity: new Date('2099-12-31T08:00:00Z') } : session());
        await move();
        expect(repo.moveBookingRepo).toHaveBeenCalled();
    });
    it('is refused past the voucher\'s validity', async () => {
        repo.getBookingForRescheduleRepo.mockImplementation(async (id) => String(id) === IDS.purchase
            ? { _id: IDS.purchase, giftValidity: new Date('2099-03-05T08:00:00Z') } : session());
        await rejects(move(), 409, /valid until 2099-03-05/);
        nothingWritten();
    });
    it('uses its own validity for an older, merged voucher', async () => {
        repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking({ bookingType: 'gift', giftValidity: new Date('2099-03-05T08:00:00Z') }));
        await rejects(move(), 409, /valid until/);
    });
});

describe('moving a booking — when things change underneath', () => {
    it('refuses to move twice (a double click, or two admins)', async () => {
        repo.moveBookingRepo.mockResolvedValue(null);
        await rejects(move(), 409, REASONS.changed);
        expect(mail.sendRescheduleMail).not.toHaveBeenCalled();
        expect(repo.updateOrderItemSlotRepo).not.toHaveBeenCalled();
    });
    it('puts the booking back when another booking took the room at the same moment', async () => {
        repo.evaluateStudioSlot
            .mockResolvedValueOnce({ available: true, remaining: 4 })
            .mockResolvedValueOnce({ available: false, remaining: 0, reason: 'full' });
        await rejects(move(), 409, REASONS.lostRace);
        expect(repo.undoMoveBookingRepo).toHaveBeenCalledTimes(1);
        const [moved, original] = repo.undoMoveBookingRepo.mock.calls[0];
        expect(moved.bookingDate).toBe(NEW_DATE);
        expect(original).toMatchObject({ bookingDate: OLD_DATE, slotId: IDS.slotA, startTime: '10:30 AM' });
        expect(mail.sendRescheduleMail).not.toHaveBeenCalled();
        expect(repo.updateOrderItemSlotRepo).not.toHaveBeenCalled();
    });
    it('puts the booking back when the second count itself fails', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        repo.evaluateStudioSlot.mockResolvedValueOnce({ available: true, remaining: 4 }).mockRejectedValueOnce(new Error('db gone'));
        await expect(move()).rejects.toThrow('db gone');
        expect(repo.undoMoveBookingRepo).toHaveBeenCalledTimes(1);
        expect(mail.sendRescheduleMail).not.toHaveBeenCalled();
    });
});

describe('taking the old block down', () => {
    const block = (id, over = {}) => ({ _id: id, date: OLD_DATE, allSlots: false, startTime: '10:30 AM', endTime: '12:00 PM', reason: 'Event', ...over });
    it('removes a chosen block that sits on the booking\'s old date, after the move', async () => {
        blocksRepo.fetchBlockedTimesForDate.mockResolvedValue([block(IDS.block1)]);
        const result = await move({ removeBlockIds: [IDS.block1] });
        expect(blocksRepo.fetchBlockedTimesForDate).toHaveBeenCalledWith(OLD_DATE);
        expect(blocksRepo.deleteBlockedTimeById).toHaveBeenCalledWith(IDS.block1);
        expect(repo.moveBookingRepo.mock.invocationCallOrder[0]).toBeLessThan(blocksRepo.deleteBlockedTimeById.mock.invocationCallOrder[0]);
        expect(result.blocksRemoved).toEqual([IDS.block1]);
    });
    it('leaves alone a block that is not on the old date', async () => {
        blocksRepo.fetchBlockedTimesForDate.mockResolvedValue([block(IDS.block1)]);
        const result = await move({ removeBlockIds: [IDS.block2] });
        expect(blocksRepo.deleteBlockedTimeById).not.toHaveBeenCalled();
        expect(result.blocksNotRemoved).toEqual([{ id: IDS.block2, reason: expect.stringMatching(/not on the booking/) }]);
    });
    it('ignores a block reference that is not an id', async () => {
        const result = await move({ removeBlockIds: ['nope'] });
        expect(blocksRepo.deleteBlockedTimeById).not.toHaveBeenCalled();
        expect(result.blocksNotRemoved).toHaveLength(1);
    });
    it('still reports a good move when a block cannot be removed', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        blocksRepo.fetchBlockedTimesForDate.mockResolvedValue([block(IDS.block1)]);
        blocksRepo.deleteBlockedTimeById.mockRejectedValue(new Error('db'));
        const result = await move({ removeBlockIds: [IDS.block1] });
        expect(result.blocksRemoved).toEqual([]);
        expect(result.blocksNotRemoved).toHaveLength(1);
        expect(result.bookingNumber).toBe('WB-1');
    });
    it('removes nothing when the move is refused', async () => {
        repo.evaluateStudioSlot.mockResolvedValue({ available: false, reason: 'full' });
        await rejects(move({ removeBlockIds: [IDS.block1] }), 409, /full/);
        expect(blocksRepo.deleteBlockedTimeById).not.toHaveBeenCalled();
    });
});

describe('the options the admin screen shows', () => {
    it('lists the blocks on the current date that cover the booking\'s time', async () => {
        blocksRepo.fetchBlockedTimesForDate.mockResolvedValue([
            { _id: IDS.block1, date: OLD_DATE, allSlots: false, startTime: '10:30 AM', endTime: '12:00 PM', reason: 'Event' },
            { _id: IDS.block2, date: OLD_DATE, allSlots: false, startTime: '6:00 PM', endTime: '7:30 PM', reason: 'Other' },
        ]);
        const result = await getRescheduleOptionsUseCase({ bookingId: IDS.booking });
        expect(result.booking).toMatchObject({ date: OLD_DATE, guests: 4, workshopTitle: 'Adults Pottery', slot: { startTime: '10:30 AM' } });
        expect(result.blocksOnCurrentDate.map((b) => b.id)).toEqual([IDS.block1]);
        expect(result.slots).toEqual([]);
    });
    it('answers yes or no, with the reason, for each slot on a chosen date', async () => {
        repo.evaluateStudioSlot
            .mockResolvedValueOnce({ available: true, remaining: 12 })
            .mockResolvedValueOnce({ available: false, remaining: 0, reason: 'Only 2 seats remaining' })
            .mockResolvedValueOnce({ available: true, remaining: 7 });
        const result = await getRescheduleOptionsUseCase({ bookingId: IDS.booking, date: NEW_DATE, now: NOW });
        expect(result.date).toBe(NEW_DATE);
        expect(result.slots.map((s) => [s.slotId, s.available, s.reason, s.remaining])).toEqual([
            [IDS.slotA, true, null, 12], [IDS.slotB, false, 'Only 2 seats remaining', 0], [IDS.slotC, true, null, 7],
        ]);
    });
    it('marks the slot it is already on as not available', async () => {
        const result = await getRescheduleOptionsUseCase({ bookingId: IDS.booking, date: OLD_DATE, now: NOW });
        expect(result.slots.find((s) => s.slotId === IDS.slotA)).toMatchObject({ available: false, reason: REASONS.sameSlot });
    });
    it('refuses a bad date, and a booking that cannot be moved', async () => {
        await rejects(getRescheduleOptionsUseCase({ bookingId: IDS.booking, date: 'x' }), 400, REASONS.badDate);
        repo.getBookingForRescheduleRepo.mockResolvedValue(makeBooking({ paymentStatus: 'pending' }));
        await rejects(getRescheduleOptionsUseCase({ bookingId: IDS.booking }), 400, REASONS.notPaid);
    });
});
