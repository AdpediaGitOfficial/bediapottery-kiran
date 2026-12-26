"use strict";
/**
 * The purchaser gets ONE email for every gift voucher bought in an order, with
 * each voucher's details in the message and every PDF attached. The standard
 * booking confirmation, used when a voucher is redeemed, shows the voucher code
 * and says the session was paid for by the voucher.
 *
 * Only the transport (sendEmail) is mocked; the real templates run.
 */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('./mailService', () => ({
    sendEmail: jest.fn().mockResolvedValue(undefined),
    POTTERY_MAIL_NAME: 'Bedia Pottery',
}));
const mailService_1 = require("./mailService");
const mail = require("./workshopBookingMailService");
const voucher = (n, overrides = {}) => ({
    booking: {
        _id: `64f0c0ffee00000000000a0${n}`,
        customer: { firstName: 'Sara', lastName: 'Ali', email: 'sara@example.com' },
        totalPeople: n,
        giftValidity: '2027-10-16T00:00:00.000Z',
        giftDetails: { giftFor: n === 1 ? 'Kids' : 'Adults', recipientName: `Friend ${n}` },
        items: [{ optionTitle: 'Ceramic Clay - Kids', people: n }],
    },
    voucherPath: `/tmp/voucher-${n}.pdf`,
    voucherCode: `BPCODE000${n}`,
    ...overrides,
});
const sent = () => mailService_1.sendEmail.mock.calls[0];
// sendEmail(to, subject, text, html, attachments, cc, options)
const html = () => sent()[3];
beforeEach(() => {
    jest.clearAllMocks();
    process.env.CC_EMAIL = 'studio@example.com';
    process.env.FRONTEND_URL = 'https://bediapottery.ae';
});
describe('gift voucher purchase email', () => {
    it('one voucher: one email with the voucher details and one PDF', async () => {
        await mail.sendGiftVouchersMail({ vouchers: [voucher(1)] });
        expect(mailService_1.sendEmail).toHaveBeenCalledTimes(1);
        expect(sent()[0]).toBe('sara@example.com');
        expect(sent()[1]).toBe('Your Bedia Pottery Gift Card');
        expect(sent()[4]).toEqual([{ filename: 'gift-voucher.pdf', path: '/tmp/voucher-1.pdf' }]);
        expect(sent()[5]).toEqual(['studio@example.com']);
        expect(html()).toContain('BPCODE0001');
        expect(html()).toContain("Kids' Pottery Experience");
        expect(html()).toContain('16 October 2027');
        expect(html()).toContain('Friend 1');
        expect(html()).toContain('https://bediapottery.ae/redeem?ref=64f0c0ffee00000000000a01');
        expect(html()).not.toContain('Gift voucher 1 of');
    });
    it('several vouchers: still ONE email, every PDF attached and every voucher listed', async () => {
        await mail.sendGiftVouchersMail({ vouchers: [voucher(1), voucher(2), voucher(3)] });
        expect(mailService_1.sendEmail).toHaveBeenCalledTimes(1);
        expect(sent()[1]).toBe('Your Bedia Pottery Gift Cards');
        expect(sent()[4]).toEqual([
            { filename: 'gift-voucher-1.pdf', path: '/tmp/voucher-1.pdf' },
            { filename: 'gift-voucher-2.pdf', path: '/tmp/voucher-2.pdf' },
            { filename: 'gift-voucher-3.pdf', path: '/tmp/voucher-3.pdf' },
        ]);
        for (const code of ['BPCODE0001', 'BPCODE0002', 'BPCODE0003']) {
            expect(html()).toContain(code);
        }
        expect(html()).toContain('Gift voucher 2 of 3');
        expect(html()).toContain('3 gift cards');
    });
    it('the wording calls each attachment a Bedia Gift Certificate, and never says "PDF" to the customer', async () => {
        const visibleText = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
        await mail.sendGiftVouchersMail({ vouchers: [voucher(1), voucher(2)] });
        expect(html()).toContain('Please find your 2 gift cards attached, one Bedia Gift Certificate for each.');
        expect(visibleText(html())).not.toMatch(/\bPDF\b/i);
        mailService_1.sendEmail.mockClear();
        await mail.sendGiftVouchersMail({ vouchers: [voucher(1)] });
        expect(html()).toContain('Please find the attached gift card.');
        expect(visibleText(html())).not.toMatch(/\bPDF\b/i);
    });
    it('writes what the buyer typed as text, never as markup', async () => {
        const v = voucher(1);
        v.booking.giftDetails.recipientName = '<img src=x onerror=alert(1)>';
        await mail.sendGiftVouchersMail({ vouchers: [v] });
        expect(html()).not.toContain('<img src=x');
        expect(html()).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });
    it('sends nothing when there is no voucher file or no purchaser address', async () => {
        await mail.sendGiftVouchersMail({ vouchers: [] });
        await mail.sendGiftVouchersMail({ vouchers: [voucher(1, { voucherPath: undefined })] });
        const noEmail = voucher(1);
        noEmail.booking.customer.email = undefined;
        await mail.sendGiftVouchersMail({ vouchers: [noEmail] });
        expect(mailService_1.sendEmail).not.toHaveBeenCalled();
    });
    it('the single-voucher helper still works', async () => {
        const { booking, voucherPath, voucherCode } = voucher(1);
        await mail.sendGiftVoucherMail({ booking, voucherPath, voucherCode });
        expect(mailService_1.sendEmail).toHaveBeenCalledTimes(1);
        expect(html()).toContain('BPCODE0001');
    });
});
describe('gift voucher emails for a big order are split so none is too large', () => {
    const MB = 1024 * 1024;
    const sizes = (map) => (file) => map[file] ?? 0;
    const bundle = (n) => Array.from({ length: n }, (_, i) => voucher(i + 1));
    it('keeps vouchers together while their PDFs fit in one email', () => {
        const list = bundle(3);
        const batches = mail.splitIntoEmailBatches(list, 12 * MB, sizes({ '/tmp/voucher-1.pdf': 4 * MB, '/tmp/voucher-2.pdf': 4 * MB, '/tmp/voucher-3.pdf': 4 * MB }));
        expect(batches.map((b) => b.length)).toEqual([3]);
    });
    it('starts a new email when the next PDF would go over the limit, keeping the order', () => {
        const list = bundle(5);
        const batches = mail.splitIntoEmailBatches(list, 12 * MB, () => 5 * MB);
        expect(batches.map((b) => b.map((v) => v.voucherCode))).toEqual([
            ['BPCODE0001', 'BPCODE0002'],
            ['BPCODE0003', 'BPCODE0004'],
            ['BPCODE0005'],
        ]);
    });
    it('a voucher bigger than the limit on its own still gets an email', () => {
        const batches = mail.splitIntoEmailBatches(bundle(2), 12 * MB, () => 20 * MB);
        expect(batches.map((b) => b.length)).toEqual([1, 1]);
    });
    it('a file that cannot be read counts as zero and never blocks the order', () => {
        expect(mail.splitIntoEmailBatches(bundle(3), 12 * MB, () => 0).map((b) => b.length)).toEqual([3]);
    });
    it('the limit leaves room: 12 MB of PDFs is about 16 MB in the email, under 20 MB', () => {
        expect(mail.MAX_EMAIL_ATTACHMENT_BYTES * 4 / 3).toBeLessThan(20 * MB);
    });
    describe('sending', () => {
        const fs = require('fs');
        const os = require('os');
        const path = require('path');
        let dir;
        let paths;
        const make = (count, bytes) => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voucher-mail-test-'));
            paths = Array.from({ length: count }, (_, i) => {
                const file = path.join(dir, `v${i + 1}.pdf`);
                fs.writeFileSync(file, Buffer.alloc(bytes));
                return file;
            });
            return paths.map((file, i) => voucher(i + 1, { voucherPath: file }));
        };
        afterEach(() => {
            if (dir)
                fs.rmSync(dir, { recursive: true, force: true });
            dir = undefined;
            jest.spyOn(console, 'error').mockRestore?.();
        });
        it('two 7 MB vouchers go as two emails, each with one PDF, numbered 1 of 2 and 2 of 2', async () => {
            await mail.sendGiftVouchersMail({ vouchers: make(2, 7 * MB) });
            expect(mailService_1.sendEmail).toHaveBeenCalledTimes(2);
            const [first, second] = mailService_1.sendEmail.mock.calls;
            expect(first[0]).toBe('sara@example.com');
            expect(second[0]).toBe('sara@example.com');
            expect(first[1]).toBe('Your Bedia Pottery Gift Cards (1 of 2)');
            expect(second[1]).toBe('Your Bedia Pottery Gift Cards (2 of 2)');
            expect(first[4]).toEqual([{ filename: 'gift-voucher-1.pdf', path: paths[0] }]);
            expect(second[4]).toEqual([{ filename: 'gift-voucher-2.pdf', path: paths[1] }]);
            expect(first[3]).toContain('Gift voucher 1 of 2');
            expect(first[3]).toContain('BPCODE0001');
            expect(first[3]).not.toContain('BPCODE0002');
            expect(second[3]).toContain('Gift voucher 2 of 2');
            expect(second[3]).toContain('BPCODE0002');
            expect(first[3]).toContain('This is email 1 of 2');
            expect(first[3]).toContain('one Bedia Gift Certificate for each card');
            expect(first[3].replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')).not.toMatch(/\bPDF\b/i);
            expect(first[5]).toEqual(['studio@example.com']);
        });
        it('small vouchers still go in one email, exactly as before', async () => {
            await mail.sendGiftVouchersMail({ vouchers: make(3, 1 * MB) });
            expect(mailService_1.sendEmail).toHaveBeenCalledTimes(1);
            expect(sent()[1]).toBe('Your Bedia Pottery Gift Cards');
            expect(sent()[4]).toHaveLength(3);
        });
        it('if one email fails the others are still sent', async () => {
            const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
            mailService_1.sendEmail.mockRejectedValueOnce(new Error('552 too big'));
            await mail.sendGiftVouchersMail({ vouchers: make(3, 7 * MB) });
            expect(mailService_1.sendEmail).toHaveBeenCalledTimes(3);
            expect(error.mock.calls.some((c) => String(c[0]).includes('GIFT VOUCHER EMAIL SEND FAILED (email 1 of 3)'))).toBe(true);
            error.mockRestore();
        });
    });
});
describe('standard booking confirmation after a voucher is redeemed', () => {
    const redeemed = {
        order: { orderNumber: 'WB-123', grandTotal: 249 },
        bookingsData: [
            {
                booking: {
                    customer: { firstName: 'Mia', lastName: 'K', phone: '050', email: 'mia@example.com' },
                    bookingDate: '2027-01-15',
                    totalPeople: 1,
                    items: [{ optionTitle: 'Ceramic Clay - Kids', people: 1 }],
                },
                workshop: { title: 'Pottery Wheel Experience' },
                slot: { startTime: '6:00 PM', endTime: '7:30 PM' },
            },
        ],
        to: 'mia@example.com',
        cc: ['sara@example.com'],
    };
    it('shows the voucher code, the date and time, and no price', async () => {
        await mail.sendWorkshopBookingConfirmationMail({ ...redeemed, voucherCode: 'BP966FD45A' });
        expect(html()).toContain('BP966FD45A');
        expect(html()).toContain('6:00 PM - 7:30 PM');
        expect(html()).toContain('January 15, 2027');
        expect(html()).toContain('Gift Voucher Redeemed');
        expect(html()).not.toContain('249 AED');
        expect(sent()[5]).toEqual(['sara@example.com']);
    });
    it('an ordinary booking is unchanged: no voucher row, the amount is shown', async () => {
        await mail.sendWorkshopBookingConfirmationMail(redeemed);
        expect(html()).not.toContain('Voucher Code');
        expect(html()).toContain('Amount Paid');
        expect(html()).toContain('249 AED');
    });
});
