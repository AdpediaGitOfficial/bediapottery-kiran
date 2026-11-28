"use strict";
/**
 * Signals mail filters use to tell a receipt from bulk mail:
 *  - the plain-text part should carry the same details as the HTML, not a stub;
 *  - no "X-Mailer: Nodemailer" header and no self-pointing List-Unsubscribe.
 *
 * Only nodemailer is mocked; the real mailService and templates run.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockSendMail = jest.fn().mockResolvedValue({ messageId: 'm1', accepted: ['a@b.c'], rejected: [], response: '250 ok' });
jest.mock('nodemailer', () => ({
    __esModule: true,
    default: {
        createTransport: jest.fn(() => ({ verify: jest.fn().mockResolvedValue(true), sendMail: mockSendMail })),
    },
}));
const { htmlToText } = require('../utils/htmlToText');
const mailService = require('./mailService');
const mail = require('./workshopBookingMailService');
const row = (label, value) => `<tr><td style="padding:3px">${label}</td><td style="padding:3px">${value}</td></tr>`;
beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
describe('htmlToText', () => {
    it('turns two-cell rows into "Label: value" lines', () => {
        const text = htmlToText(`<table>${row('Total paid', '250.00 AED')}${row('Payment date', '28 November 2026')}</table>`);
        expect(text).toBe('Total paid: 250.00 AED\nPayment date: 28 November 2026');
    });
    it('drops styles, scripts, comments and hidden preview text', () => {
        const text = htmlToText('<style>.a{color:red}</style><!-- note --><div style="display:none">preview</div><script>x()</script><p>Hello</p>');
        expect(text).toBe('Hello');
    });
    it('decodes entities and keeps short link addresses, not long ones', () => {
        const short = htmlToText('<p>Tom &amp; Jerry <a href="https://bediapottery.ae/track/abc">Track it</a></p>');
        expect(short).toBe('Tom & Jerry Track it (https://bediapottery.ae/track/abc)');
        const long = htmlToText(`<a href="https://maps.example/${'x'.repeat(150)}">Open map</a>`);
        expect(long).toBe('Open map');
    });
    it('does not print a mailto or a link whose text is the address', () => {
        expect(htmlToText('<a href="mailto:a@b.c">Email us</a>')).toBe('Email us');
        expect(htmlToText('<a href="https://x.ae/a">https://x.ae/a</a>')).toBe('https://x.ae/a');
    });
    it('returns an empty string for non-strings', () => {
        expect(htmlToText(undefined)).toBe('');
        expect(htmlToText([{ filename: 'a.pdf' }])).toBe('');
    });
});
describe('plainTextFor', () => {
    it('replaces a one-line stub with the details from the HTML', () => {
        const text = mailService.plainTextFor('Workshop Booking Confirmed', `<p>Your booking is confirmed!</p><table>${row('Guests', '2')}</table>`);
        expect(text).toContain('Your booking is confirmed!');
        expect(text).toContain('Guests: 2');
    });
    it('keeps a text that already says something', () => {
        const long = 'Your verification code is 123456. '.repeat(10);
        expect(mailService.plainTextFor(long, '<p>Different</p>')).toBe(long);
    });
    it('keeps the given text when there is no HTML', () => {
        expect(mailService.plainTextFor('Plain only', undefined)).toBe('Plain only');
    });
    it('keeps the given text when the HTML gives nothing longer', () => {
        expect(mailService.plainTextFor('Hello there', '<p>Hi</p>')).toBe('Hello there');
    });
});
describe('sendEmail headers and text', () => {
    it('sends the detailed text and leaves out X-Mailer and List-Unsubscribe', async () => {
        await mailService.sendEmail('a@b.c', 'Subject', 'Stub', `<p>Welcome</p><table>${row('Total paid', '10.00 AED')}</table>`);
        const options = mockSendMail.mock.calls[0][0];
        expect(options.text).toContain('Total paid: 10.00 AED');
        expect(options.html).toContain('Welcome');
        expect(options.headers).not.toHaveProperty('X-Mailer');
        expect(options.headers).not.toHaveProperty('List-Unsubscribe');
    });
});
describe('booking confirmation text part', () => {
    const customer = { firstName: 'Sara', lastName: 'Khan', phone: '+971 50 000 0000', email: 'sara@example.com' };
    const booking = {
        customer,
        bookingDate: '2026-12-12',
        totalPeople: 2,
        totalAmount: 498,
        items: [{ optionTitle: 'Ceramic Clay - Adults', people: 2, price: 249, subtotal: 498 }],
    };
    const order = {
        orderNumber: 'ORD-1234',
        subtotal: 498,
        taxPercent: 5,
        taxAmount: 24.9,
        grandTotal: 522.9,
        currency: 'AED',
        paymentId: 'pi_3Test123',
        updatedAt: '2026-11-28T10:00:00.000Z',
    };
    it('carries the booking and payment details', async () => {
        await mail.sendWorkshopBookingConfirmationMail({
            order,
            bookingsData: [{ booking, workshop: { title: 'Wheel Pottery' }, slot: { startTime: '4:00 PM', endTime: '6:00 PM' } }],
        });
        const text = mockSendMail.mock.calls[0][0].text;
        expect(text).toContain('Your booking is confirmed');
        expect(text).toContain('Confirmation: ORD-1234');
        expect(text).toContain('Wheel Pottery');
        expect(text).toContain('Time: 4:00 PM - 6:00 PM');
        expect(text).toContain('Total paid: 522.90 AED');
        expect(text).toContain('Payment date: 28 November 2026');
        expect(text).toContain('Payment reference: pi_3Test123');
        expect(text).not.toMatch(/<[a-z]/i);
        expect(text).not.toMatch(/\{|\}|color:|padding:/);
    });
});
