"use strict";
/** The rules for moving a paid booking — no database, no clock. */
Object.defineProperty(exports, "__esModule", { value: true });
const { parseNewDate, reschedulableReason, giftValidityReason, workshopClosedReason, REASONS } = require("./rescheduleRules");

const paid = (over = {}) => ({
    bookingType: 'pottery',
    paymentStatus: 'paid',
    bookingStatus: 'confirmed',
    bookingDate: '2099-03-02',
    slotId: '6a8d776872270315b88c50a1',
    isDeleted: false,
    ...over,
});

describe('parseNewDate', () => {
    it.each(['2099-03-02', ' 2099-03-02 ', '2024-02-29'])('accepts %j', (value) => {
        expect(parseNewDate(value)).toBe(value.trim());
    });
    it.each([
        ['an impossible day', '2099-02-30'], ['month 13', '2099-13-01'], ['a timestamp', '2099-03-02T00:00:00Z'],
        ['slashes', '02/03/2099'], ['empty', ''], ['a number', 20990302], ['null', null], ['undefined', undefined],
        ['a leap day in a normal year', '2023-02-29'],
    ])('refuses %s', (_label, value) => expect(parseNewDate(value)).toBeNull());
});

describe('reschedulableReason', () => {
    it.each([['pottery'], ['events'], ['gift']])('lets a paid %s booking with a date be moved', (bookingType) => {
        expect(reschedulableReason(paid({ bookingType }))).toBeNull();
    });
    it('never touches the main site (Privé) bookings', () => {
        expect(reschedulableReason(paid({ bookingType: 'normal' }))).toBe(REASONS.otherApp);
        expect(reschedulableReason(paid({ bookingType: undefined }))).toBe(REASONS.otherApp);
    });
    it.each([
        ['missing', null, REASONS.notFound],
        ['deleted', paid({ isDeleted: true }), REASONS.notFound],
        ['unpaid', paid({ paymentStatus: 'pending', bookingStatus: 'pending' }), REASONS.notPaid],
        ['failed payment', paid({ paymentStatus: 'failed' }), REASONS.notPaid],
        ['refunded', paid({ paymentStatus: 'refunded' }), REASONS.cancelled],
        ['cancelled', paid({ bookingStatus: 'cancelled' }), REASONS.cancelled],
        ['an unredeemed gift voucher (no date)', paid({ bookingType: 'gift', bookingDate: undefined, slotId: undefined }), REASONS.noDate],
        ['no slot', paid({ slotId: undefined }), REASONS.noDate],
        ['completed', paid({ bookingStatus: 'completed' }), REASONS.finished],
        ['collected', paid({ bookingStatus: 'collected' }), REASONS.finished],
        ['tracking already started', paid({ tracking: { status: 'drying' } }), REASONS.finished],
    ])('refuses a booking that is %s', (_label, booking, expected) => {
        expect(reschedulableReason(booking)).toBe(expected);
    });
});

describe('giftValidityReason', () => {
    it('has no limit when the voucher has no expiry', () => {
        expect(giftValidityReason(undefined, '2099-03-02')).toBeNull();
        expect(giftValidityReason(null, '2099-03-02')).toBeNull();
    });
    it('allows the last valid day and refuses the day after', () => {
        const validity = new Date('2099-03-02T08:00:00Z'); // 12:00 in UAE, still the 2nd
        expect(giftValidityReason(validity, '2099-03-02')).toBeNull();
        expect(giftValidityReason(validity, '2099-03-01')).toBeNull();
        expect(giftValidityReason(validity, '2099-03-03')).toMatch(/valid until 2099-03-02/);
    });
    it('reads the expiry as a UAE calendar day', () => {
        // 21:00 UTC on the 2nd is already the 3rd in the UAE.
        expect(giftValidityReason(new Date('2099-03-02T21:00:00Z'), '2099-03-03')).toBeNull();
    });
});

describe('workshopClosedReason', () => {
    const day = (date) => new Date(date).toLocaleDateString('en-US', { weekday: 'long' });
    it('is open by default', () => expect(workshopClosedReason({}, '2099-03-02')).toBeNull());
    it('refuses a closed date', () => {
        expect(workshopClosedReason({ nonAvailabilityDates: ['2099-03-02'] }, '2099-03-02')).toBe('Workshop not available on this date');
    });
    it('refuses a closed weekday', () => {
        const weekday = day('2099-03-02');
        expect(workshopClosedReason({ nonAvailabilityDays: [weekday] }, '2099-03-02')).toBe(`Workshop not available on ${weekday}`);
    });
    it('is not bothered by other dates and days', () => {
        expect(workshopClosedReason({ nonAvailabilityDates: ['2099-03-09'], nonAvailabilityDays: ['Nothingday'] }, '2099-03-02')).toBeNull();
    });
});
