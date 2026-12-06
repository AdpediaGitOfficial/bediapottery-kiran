"use strict";
/** The "your booking has been rescheduled" email: who gets it, what it says, and what it reports back. */
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('./mailService', () => ({ sendEmail: jest.fn(), POTTERY_MAIL_NAME: 'Bediapottery' }));
const { sendEmail } = require('./mailService');
const { sendRescheduleMail } = require('./potteryTrackingMailService');

const booking = (over = {}) => ({ bookingNumber: 'WB-1765000000000-512', totalPeople: 4, customer: { firstName: 'Sonia', email: 'sonia@example.com' }, ...over });
const input = (over = {}) => ({
    booking: booking(),
    workshopTitle: 'Adults Pottery Workshop',
    from: { date: '2099-03-02', startTime: '10:30 AM', endTime: '12:00 PM' },
    to: { date: '2099-03-09', startTime: '2:00 PM', endTime: '3:30 PM' },
    ...over,
});
const sent = () => sendEmail.mock.calls[0];

beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.CC_EMAIL;
    delete process.env.TRACKING_TEST_EMAIL;
    sendEmail.mockResolvedValue({ accepted: ['sonia@example.com'] });
});

describe('sendRescheduleMail', () => {
    it('goes to the customer, from the pottery sender, and reports that it was accepted', async () => {
        expect(await sendRescheduleMail(input())).toBe(true);
        const [to, subject, text, html, attachments, cc, options] = sent();
        expect(to).toBe('sonia@example.com');
        expect(subject).toBe('Your Bedia Pottery booking has been rescheduled');
        expect(options).toEqual({ fromName: 'Bediapottery' });
        expect(attachments).toBeUndefined();
        expect(cc).toBeUndefined();
        expect(text).toContain('Monday, 09 March 2099');
        expect(html).toContain('Your Booking Has Been Rescheduled');
    });
    it('shows the old and the new date and time, and says the new one replaces the old confirmation', async () => {
        await sendRescheduleMail(input());
        const html = sent()[3];
        expect(html).toContain('Monday, 02 March 2099');
        expect(html).toContain('10:30 AM – 12:00 PM');
        expect(html).toContain('Monday, 09 March 2099');
        expect(html).toContain('2:00 PM – 3:30 PM');
        expect(html).toContain('line-through'); // the old one is struck out
        expect(html).toContain('replaces the date and time in your earlier confirmation');
        expect(html).toContain('WB-1765000000000-512');
        expect(html).toContain('Adults Pottery Workshop');
        expect(html).toContain('Hi Sonia,');
    });
    it('does not show the studio\'s private reason or anything else about the admin', async () => {
        await sendRescheduleMail({ ...input(), reason: 'Instructor sick', adminId: 'admin@bediapottery.ae' });
        expect(sent()[3]).not.toContain('Instructor sick');
        expect(sent()[3]).not.toContain('admin@bediapottery.ae');
    });
    it('copies the studio when CC_EMAIL is set', async () => {
        process.env.CC_EMAIL = 'studio@bediapottery.ae';
        await sendRescheduleMail(input());
        expect(sent()[5]).toEqual(['studio@bediapottery.ae']);
    });
    it('uses the test inbox when the studio has set one up for reviewing emails', async () => {
        process.env.TRACKING_TEST_EMAIL = 'review@example.com';
        jest.resetModules();
        const mod = require('./potteryTrackingMailService');
        const { sendEmail: again } = require('./mailService');
        again.mockResolvedValue({ accepted: ['x'] });
        await mod.sendRescheduleMail(input());
        expect(again.mock.calls[0][0]).toBe('review@example.com');
    });
    it('escapes a customer name that contains markup', async () => {
        await sendRescheduleMail(input({ booking: booking({ customer: { firstName: '<b>Sonia</b>', email: 'sonia@example.com' } }) }));
        expect(sent()[3]).toContain('Hi &lt;b&gt;Sonia&lt;/b&gt;,');
        expect(sent()[3]).not.toContain('Hi <b>Sonia');
    });
    it('says "Hi there" when there is no first name', async () => {
        await sendRescheduleMail(input({ booking: booking({ customer: { email: 'sonia@example.com' } }) }));
        expect(sent()[3]).toContain('Hi there,');
    });
    it('reports false, and sends nothing, when there is no email address', async () => {
        expect(await sendRescheduleMail(input({ booking: booking({ customer: { firstName: 'Sonia' } }) }))).toBe(false);
        expect(sendEmail).not.toHaveBeenCalled();
    });
    it('reports false when the mail server gave nothing back (it refused)', async () => {
        sendEmail.mockResolvedValue(undefined);
        expect(await sendRescheduleMail(input())).toBe(false);
    });
    it('reports false when nobody was accepted', async () => {
        sendEmail.mockResolvedValue({ accepted: [], rejected: ['sonia@example.com'] });
        expect(await sendRescheduleMail(input())).toBe(false);
    });
    it('reports false instead of throwing when sending throws', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        sendEmail.mockRejectedValue(new Error('smtp down'));
        expect(await sendRescheduleMail(input())).toBe(false);
    });
});
