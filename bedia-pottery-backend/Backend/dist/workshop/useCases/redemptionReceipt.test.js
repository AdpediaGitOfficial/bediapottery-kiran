"use strict";
/**
 * The receipt shown when a redeemed voucher's link is reopened. The link is also
 * held by the buyer, so the receipt must never carry the redeemer's phone, address
 * or full email.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const VOUCHER_ID = '6a8d776872270315b88c5f01';
const SESSION_ID = '6a8d776872270315b88c5f02';
let mockVoucher;
let mockSession;
jest.mock('../repos/redemptionReceiptRepo', () => ({
    getRedeemedVoucherRepo: jest.fn(async (id) => (mockVoucher && id === VOUCHER_ID ? mockVoucher : null)),
    getRedeemedSessionRepo: jest.fn(async (sessionId, voucherId) => mockSession && String(sessionId) === SESSION_ID && voucherId === VOUCHER_ID ? mockSession : null),
}));
jest.mock('../repos/workshopRepo', () => ({
    getWorkshopByIdRepo: jest.fn(async () => ({ title: 'Pottery Wheel Workshop' })),
}));
const { getRedemptionReceiptUseCase, maskEmail, maskVoucherCode } = require('./redemptionReceiptUseCase');
// 2099-03-02 18:00 in UAE; the workshop day ends 23:59 UAE.
const BEFORE = Date.UTC(2099, 2, 1, 12, 0, 0);
const SAME_DAY_EVENING = Date.UTC(2099, 2, 2, 17, 0, 0); // 21:00 UAE
const NEXT_DAY = Date.UTC(2099, 2, 3, 8, 0, 0); // 12:00 UAE next day
beforeEach(() => {
    mockVoucher = { _id: VOUCHER_ID, redeemedBookingId: SESSION_ID, giftDetails: { voucherCode: 'BP9F3A21C7' } };
    mockSession = {
        _id: SESSION_ID,
        bookingNumber: 'WB-222-2',
        bookingStatus: 'confirmed',
        bookingDate: '2099-03-02',
        startTime: '6:00 PM',
        endTime: '7:30 PM',
        totalPeople: 2,
        workshopId: 'w1',
        customer: { firstName: 'Sonia', email: 'sonia@gmail.com' },
    };
});
describe('masking', () => {
    it('hides the middle of the voucher code', () => {
        expect(maskVoucherCode('BP9F3A21C7')).toBe('BP9F...C7');
        expect(maskVoucherCode('AB12')).toBe('AB****');
        expect(maskVoucherCode('')).toBe('');
    });
    it('hides the start of the email but keeps the domain, where typos are', () => {
        expect(maskEmail('sonia@gmial.com')).toBe('so***@gmial.com');
        expect(maskEmail('al@x.com')).toBe('a***@x.com');
        expect(maskEmail('nonsense')).toBe('');
        expect(maskEmail(undefined)).toBe('');
    });
});
describe('an upcoming session', () => {
    it('gives the reference, the session and a masked code and email', async () => {
        const result = await getRedemptionReceiptUseCase(VOUCHER_ID, BEFORE);
        expect(result).toEqual({
            status: 'upcoming',
            receipt: {
                bookingNumber: 'WB-222-2',
                workshopTitle: 'Pottery Wheel Workshop',
                bookingDate: '2099-03-02',
                startTime: '6:00 PM',
                endTime: '7:30 PM',
                guests: 2,
                firstName: 'Sonia',
                voucherCode: 'BP9F...C7',
                email: 'so***@gmail.com',
            },
        });
    });
    it('is still a receipt on the day of the workshop, even after it has started', async () => {
        const result = await getRedemptionReceiptUseCase(VOUCHER_ID, SAME_DAY_EVENING);
        expect(result.status).toBe('upcoming');
    });
    it('never carries the phone, address, full email or full code', async () => {
        mockSession.customer = { firstName: 'Sonia', lastName: 'Khan', phone: '+971555555555', address: 'Marina', email: 'sonia@gmail.com' };
        const text = JSON.stringify(await getRedemptionReceiptUseCase(VOUCHER_ID, BEFORE));
        for (const secret of ['Khan', '971555555555', 'Marina', 'sonia@gmail.com', 'BP9F3A21C7']) {
            expect(text).not.toContain(secret);
        }
    });
    it('leaves out a placeholder first name', async () => {
        mockSession.customer.firstName = '-';
        expect((await getRedemptionReceiptUseCase(VOUCHER_ID, BEFORE)).receipt.firstName).toBe('');
    });
});
describe('after the workshop', () => {
    it('is a thank-you with the date only, once the workshop day has passed', async () => {
        expect(await getRedemptionReceiptUseCase(VOUCHER_ID, NEXT_DAY)).toEqual({ status: 'completed', bookingDate: '2099-03-02' });
    });
    it('is a thank-you when the session is marked completed', async () => {
        mockSession.bookingStatus = 'completed';
        expect((await getRedemptionReceiptUseCase(VOUCHER_ID, BEFORE)).status).toBe('completed');
    });
});
describe('a cancelled session', () => {
    it('says it was cancelled and gives nothing else', async () => {
        mockSession.bookingStatus = 'cancelled';
        expect(await getRedemptionReceiptUseCase(VOUCHER_ID, BEFORE)).toEqual({ status: 'cancelled' });
    });
});
describe('everything else is the same "not available"', () => {
    const rejects = (id) => expect(getRedemptionReceiptUseCase(id, BEFORE)).rejects.toMatchObject({ message: 'Receipt not available', statusCode: 404 });
    it('unknown, malformed or non-text link references', async () => {
        await rejects('6a8d776872270315b88c5fff');
        await rejects('not-an-id');
        await rejects({ $ne: null });
        await rejects(undefined);
    });
    it('a voucher that has not been redeemed', async () => {
        mockVoucher = null;
        await rejects(VOUCHER_ID);
    });
    it('a voucher with no session linked', async () => {
        mockVoucher.redeemedBookingId = undefined;
        await rejects(VOUCHER_ID);
    });
    it('a session that was removed', async () => {
        mockSession = null;
        await rejects(VOUCHER_ID);
    });
});
