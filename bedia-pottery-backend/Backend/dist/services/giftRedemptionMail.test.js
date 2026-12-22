"use strict";
/**
 * What the studio, the buyer and the recipient are told when a voucher is redeemed.
 * The point of these tests is who sees what:
 *   - the studio sees everything;
 *   - the buyer sees the voucher, the reference and the recipient's first name only;
 *   - nobody but the studio sees the other party's contact details.
 */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('./mailService', () => ({
    sendEmail: jest.fn().mockResolvedValue(undefined),
    POTTERY_MAIL_NAME: 'Bedia Pottery',
}));
jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
const mailService = require("./mailService");
const logger = require("../config/logger").default;
const redeemed = require("./giftRedemptionMailService");
const CODE = 'BPAB12CD';
const purchase = (overrides = {}) => ({
    _id: 'sale1',
    bookingNumber: 'WB-111-1',
    grandTotal: 493.5,
    currency: 'AED',
    giftValidity: new Date('2027-06-30T00:00:00Z'),
    customer: { firstName: 'Bina', lastName: 'Buyer', phone: '+971500000009', email: 'buyer@example.com' },
    ...overrides,
});
const session = (overrides = {}) => ({
    _id: '6a8d776872270315b88c0002',
    bookingNumber: 'WB-222-2',
    bookingDate: '2099-03-02',
    startTime: '6:00 PM',
    endTime: '7:30 PM',
    totalPeople: 2,
    currency: 'AED',
    items: [{ optionTitle: 'Air-Dry Clay', people: 2 }],
    customer: {
        firstName: 'Sonia',
        lastName: 'Khan',
        phone: '+971555555555',
        email: 'sonia@example.com',
        address: 'Dubai Marina, Tower 4 <b>',
    },
    ...overrides,
});
const input = (overrides = {}) => ({
    purchase: purchase(),
    session: session(),
    workshop: { title: 'Pottery Wheel Workshop' },
    slot: { startTime: '6:00 PM', endTime: '7:30 PM' },
    voucherCode: CODE,
    redeemedOn: new Date('2026-12-22T10:00:00Z'),
    ...overrides,
});
beforeEach(() => {
    jest.clearAllMocks();
    process.env.BASE_URL = 'https://api.example.test';
    process.env.CC_EMAIL = 'studio@example.com';
    delete process.env.REDEMPTION_ALERT_EMAIL;
    delete process.env.DASHBOARD_BASE_URL;
});
describe('who the studio alert goes to', () => {
    it('is CC_EMAIL by default', () => {
        expect(redeemed.adminAlertRecipients()).toEqual(['studio@example.com']);
    });
    it('adds the extra alert addresses, with no duplicates, whatever the case or separator', () => {
        process.env.REDEMPTION_ALERT_EMAIL = 'Studio@example.com; manager@example.com, ops@example.com';
        expect(redeemed.adminAlertRecipients()).toEqual(['studio@example.com', 'manager@example.com', 'ops@example.com']);
    });
    it('ignores empty and non-address entries', () => {
        process.env.CC_EMAIL = '';
        process.env.REDEMPTION_ALERT_EMAIL = ' ; nonsense ,';
        expect(redeemed.adminAlertRecipients()).toEqual([]);
    });
});
describe('the studio alert', () => {
    it('is sent to the studio with a subject that names the voucher', async () => {
        await expect(redeemed.sendGiftRedeemedAdminMail(input())).resolves.toBe(true);
        const [to, subject, , html, attachments, cc] = mailService.sendEmail.mock.calls[0];
        expect(to).toBe('studio@example.com');
        expect(subject).toBe(`Voucher redeemed - workshop booked - ${CODE}`);
        expect(attachments).toBeUndefined();
        expect(cc).toBeUndefined();
        expect(typeof html).toBe('string');
    });
    it('shows the redeemer exactly as typed, the booking, the voucher and the buyer', () => {
        const html = redeemed.buildGiftRedeemedAdminHtml(input());
        for (const text of [
            'WB-222-2',
            'Pottery Wheel Workshop',
            'Air-Dry Clay',
            'Monday, March 02, 2099',
            '6:00 PM - 7:30 PM',
            'Sonia Khan',
            '+971555555555',
            'sonia@example.com',
            'Dubai Marina, Tower 4 &lt;b&gt;',
            CODE,
            'WB-111-1',
            '30 June 2027',
            'Bina Buyer',
            '+971500000009',
            'buyer@example.com',
        ]) {
            expect(html).toContain(text);
        }
    });
    it('says nothing more is due: AED 0.00, paid by the voucher, with its value', () => {
        const html = redeemed.buildGiftRedeemedAdminHtml(input());
        expect(html).toContain('AED 0.00 - paid by voucher (value AED 493.50)');
        expect(html).toContain('No further payment is due');
    });
    it('escapes what the customer typed', () => {
        const html = redeemed.buildGiftRedeemedAdminHtml(input({ session: session({ customer: { firstName: '<script>x</script>', lastName: 'K', email: 'a@b.c' } }) }));
        expect(html).not.toContain('<script>');
        expect(html).toContain('&lt;script&gt;');
    });
    it('has a dashboard button only when the dashboard address is set', () => {
        expect(redeemed.buildGiftRedeemedAdminHtml(input())).not.toContain('Open booking in dashboard');
        process.env.DASHBOARD_BASE_URL = 'https://dashboard.example.test/';
        const html = redeemed.buildGiftRedeemedAdminHtml(input());
        expect(html).toContain('Open booking in dashboard');
        expect(html).toContain('https://dashboard.example.test/admin/booking-detail/6a8d776872270315b88c0002');
    });
    it('copes with a recipient who gave no address or a one-word name', () => {
        const html = redeemed.buildGiftRedeemedAdminHtml(input({ session: session({ customer: { firstName: 'Sonia', lastName: '-', phone: '1', email: 's@x.y' } }) }));
        expect(html).toContain('Sonia');
        expect(html).not.toContain('Sonia -');
        expect(html).not.toContain('>Address<');
    });
    it('is not sent, and says so in the log, when nobody is set to receive it', async () => {
        process.env.CC_EMAIL = '';
        await expect(redeemed.sendGiftRedeemedAdminMail(input())).resolves.toBe(false);
        expect(mailService.sendEmail).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });
    it('logs a failure instead of throwing', async () => {
        mailService.sendEmail.mockRejectedValueOnce(new Error('smtp down'));
        await expect(redeemed.sendGiftRedeemedAdminMail(input())).resolves.toBe(false);
        expect(logger.error).toHaveBeenCalledWith('GIFT VOUCHER REDEEMED ADMIN ALERT FAILED', expect.objectContaining({ voucherCode: CODE, errorMessage: 'smtp down' }));
    });
});
describe('the buyer\'s note', () => {
    it('goes to the buyer alone, with its own subject', async () => {
        await expect(redeemed.sendGiftRedeemedBuyerMail(input())).resolves.toBe(true);
        const [to, subject, , , , cc] = mailService.sendEmail.mock.calls[0];
        expect(to).toBe('buyer@example.com');
        expect(subject).toBe('Your gift has been redeemed - Bedia Pottery');
        expect(cc).toBeUndefined();
    });
    it('gives the voucher, the reference, the workshop and the date, and the recipient\'s first name', () => {
        const html = redeemed.buildGiftRedeemedBuyerHtml(input());
        for (const text of [CODE, 'WB-111-1', 'Pottery Wheel Workshop', '22 December 2026', 'Sonia', 'Dear Bina']) {
            expect(html).toContain(text);
        }
    });
    it('keeps the recipient\'s details private', () => {
        const html = redeemed.buildGiftRedeemedBuyerHtml(input());
        for (const text of ['Khan', '+971555555555', 'sonia@example.com', 'Dubai Marina', '6:00 PM', 'WB-222-2', 'Monday', 'March']) {
            expect(html).not.toContain(text);
        }
    });
    it('shows no price', () => {
        const html = redeemed.buildGiftRedeemedBuyerHtml(input());
        expect(html).not.toMatch(/AED\s*\d/);
    });
    it('is skipped when the buyer is the one who redeemed (they have the confirmation)', async () => {
        const same = input({ session: session({ customer: { ...session().customer, email: 'BUYER@example.com' } }) });
        await expect(redeemed.sendGiftRedeemedBuyerMail(same)).resolves.toBe(false);
        expect(mailService.sendEmail).not.toHaveBeenCalled();
    });
    it('is skipped, with a log line, when the buyer has no email', async () => {
        const none = input({ purchase: purchase({ customer: { firstName: 'Bina', lastName: 'Buyer', email: '' } }) });
        await expect(redeemed.sendGiftRedeemedBuyerMail(none)).resolves.toBe(false);
        expect(mailService.sendEmail).not.toHaveBeenCalled();
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('buyer has no email'), expect.anything());
    });
    it('logs a failure instead of throwing', async () => {
        mailService.sendEmail.mockRejectedValueOnce(new Error('rejected'));
        await expect(redeemed.sendGiftRedeemedBuyerMail(input())).resolves.toBe(false);
        expect(logger.error).toHaveBeenCalledWith('GIFT VOUCHER REDEEMED BUYER NOTE FAILED', expect.objectContaining({ errorMessage: 'rejected' }));
    });
    it('does not name a recipient it does not know', () => {
        const html = redeemed.buildGiftRedeemedBuyerHtml(input({ session: session({ customer: { firstName: '', lastName: '', email: 's@x.y' } }) }));
        expect(html).toContain('your recipient');
    });
});
describe('the notifications together', () => {
    it('logs the redemption once, then sends the studio alert and the buyer note', async () => {
        const result = await redeemed.sendGiftRedeemedNotifications(input());
        expect(result).toEqual({ admin: true, buyer: true });
        expect(logger.info).toHaveBeenCalledWith('GIFT VOUCHER REDEEMED', expect.objectContaining({ voucherCode: CODE, saleReference: 'WB-111-1', bookingNumber: 'WB-222-2' }));
        expect(mailService.sendEmail.mock.calls.map((c) => c[0]).sort()).toEqual(['buyer@example.com', 'studio@example.com']);
    });
    it('still sends the buyer note when the studio alert fails, and the other way round', async () => {
        mailService.sendEmail.mockImplementation(async (to) => {
            if (to === 'studio@example.com')
                throw new Error('down');
        });
        await expect(redeemed.sendGiftRedeemedNotifications(input())).resolves.toEqual({ admin: false, buyer: true });
        mailService.sendEmail.mockImplementation(async (to) => {
            if (to === 'buyer@example.com')
                throw new Error('down');
        });
        await expect(redeemed.sendGiftRedeemedNotifications(input())).resolves.toEqual({ admin: true, buyer: false });
        mailService.sendEmail.mockResolvedValue(undefined);
    });
    it('sends only the studio alert when buyer and redeemer share an email', async () => {
        const same = input({ session: session({ customer: { ...session().customer, email: 'buyer@example.com' } }) });
        await expect(redeemed.sendGiftRedeemedNotifications(same)).resolves.toEqual({ admin: true, buyer: false });
        expect(mailService.sendEmail).toHaveBeenCalledTimes(1);
    });
    it('never throws, even when given nothing', async () => {
        await expect(redeemed.sendGiftRedeemedNotifications({})).resolves.toEqual(expect.any(Object));
    });
});
