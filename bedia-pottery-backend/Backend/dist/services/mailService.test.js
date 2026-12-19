"use strict";
/**
 * Where mail is sent from. With SMTP_HOST, SMTP_USER and SMTP_PASSWORD set, mail
 * goes through that mail server (the IONOS mailbox) and falls back to Gmail if it
 * fails. Without them it goes through Gmail exactly as before.
 *
 * Only nodemailer is mocked; no real server or password is used.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const mockTransports = [];
jest.mock('nodemailer', () => ({
    __esModule: true,
    default: {
        createTransport: jest.fn((config) => {
            const transport = {
                config,
                verify: jest.fn().mockResolvedValue(true),
                sendMail: jest.fn().mockResolvedValue({
                    messageId: '<id@test>',
                    accepted: ['customer@example.com'],
                    rejected: [],
                    response: '250 OK',
                    envelope: { from: 'x@example.com' },
                }),
            };
            mockTransports.push(transport);
            return transport;
        }),
    },
}));
jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { info: jest.fn(), error: jest.fn() },
}));
jest.mock('../configKeys', () => ({
    __esModule: true,
    default: { CLIENT_MAIL: 'gmail-account@gmail.com', CLIENT_PASSWORD: 'gmail-app-password' },
}));
const nodemailer = require('nodemailer').default;
const logger = require('../config/logger').default;
const { sendEmail, smtpSettings } = require('./mailService');
const SMTP_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FALLBACK_TO_GMAIL'];
const setSmtp = (overrides = {}) => {
    Object.assign(process.env, {
        SMTP_HOST: 'smtp.ionos.com',
        SMTP_PORT: '587',
        SMTP_USER: 'reservations@bediapottery.ae',
        SMTP_PASSWORD: 'mailbox-password',
        MAIL_FROM: 'reservations@bediapottery.ae',
        ...overrides,
    });
};
const send = () => sendEmail('customer@example.com', 'Hello', 'text', '<p>html</p>', undefined, ['studio@example.com'], { fromName: 'Bedia Pottery' });
beforeEach(() => {
    mockTransports.length = 0;
    jest.clearAllMocks();
    SMTP_KEYS.forEach((key) => delete process.env[key]);
    process.env.MAIL_FROM = 'bediaprive@gmail.com';
    process.env.MAIL_NAME = 'Bediapottery';
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());
describe('sendEmail with no SMTP settings (as before: Gmail)', () => {
    it('logs in to Gmail, checks the connection, and sends from MAIL_FROM', async () => {
        await send();
        expect(mockTransports).toHaveLength(1);
        expect(mockTransports[0].config.service).toBe('gmail');
        expect(mockTransports[0].config.auth).toEqual({ user: 'gmail-account@gmail.com', pass: 'gmail-app-password' });
        expect(mockTransports[0].verify).toHaveBeenCalledTimes(1);
        const mail = mockTransports[0].sendMail.mock.calls[0][0];
        expect(mail.from).toEqual({ name: 'Bedia Pottery', address: 'bediaprive@gmail.com' });
        expect(mail.to).toBe('customer@example.com');
        expect(mail.cc).toEqual(['studio@example.com']);
        expect(logger.info.mock.calls[0][1].via).toBe('gmail');
    });
    it('a Gmail failure is thrown to the caller, as before', async () => {
        nodemailer.createTransport.mockImplementationOnce(() => ({
            verify: jest.fn().mockRejectedValue(Object.assign(new Error('Invalid login'), { code: 'EAUTH' })),
            sendMail: jest.fn(),
        }));
        await expect(send()).rejects.toThrow('Invalid login');
        expect(logger.error).toHaveBeenCalledWith('Error sending email', expect.objectContaining({ code: 'EAUTH', via: 'gmail' }));
    });
    it('no SMTP settings means no warning either', () => {
        expect(smtpSettings()).toBeNull();
        expect(console.warn).not.toHaveBeenCalled();
    });
});
describe('sendEmail with SMTP settings (IONOS)', () => {
    it('sends through the SMTP server as the mailbox, without Gmail', async () => {
        setSmtp();
        await send();
        expect(mockTransports).toHaveLength(1);
        const { config, verify, sendMail } = mockTransports[0];
        expect(config.service).toBeUndefined();
        expect(config).toMatchObject({ host: 'smtp.ionos.com', port: 587, secure: false, auth: { user: 'reservations@bediapottery.ae', pass: 'mailbox-password' } });
        expect(config.connectionTimeout).toBeLessThanOrEqual(15000);
        expect(verify).not.toHaveBeenCalled();
        const mail = sendMail.mock.calls[0][0];
        expect(mail.from).toEqual({ name: 'Bedia Pottery', address: 'reservations@bediapottery.ae' });
        expect(mail.headers['List-Unsubscribe']).toContain('reservations@bediapottery.ae');
        expect(logger.info.mock.calls[0][1].via).toBe('smtp.ionos.com');
    });
    it('port 465 uses SSL; the port defaults to 587', async () => {
        setSmtp({ SMTP_PORT: '465' });
        expect(smtpSettings()).toMatchObject({ port: 465, secure: true });
        setSmtp({ SMTP_PORT: '' });
        expect(smtpSettings()).toMatchObject({ port: 587, secure: false });
    });
    it('uses the mailbox as sender when MAIL_FROM is not set', async () => {
        setSmtp();
        delete process.env.MAIL_FROM;
        await send();
        expect(mockTransports[0].sendMail.mock.calls[0][0].from.address).toBe('reservations@bediapottery.ae');
    });
    it('warns when MAIL_FROM is not the mailbox', async () => {
        setSmtp({ MAIL_FROM: 'someone-else@bediapottery.ae' });
        await send();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('MAIL_FROM'));
    });
    it('settings that are only partly there are ignored, with a warning, and Gmail is used', async () => {
        process.env.SMTP_HOST = 'smtp.ionos.com';
        await send();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('incomplete'));
        expect(mockTransports[0].config.service).toBe('gmail');
    });
    it('if the SMTP server fails, the mail is sent through Gmail instead, as the Gmail account', async () => {
        setSmtp();
        nodemailer.createTransport.mockImplementationOnce((config) => {
            const transport = { config, verify: jest.fn(), sendMail: jest.fn().mockRejectedValue(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 })) };
            mockTransports.push(transport);
            return transport;
        });
        const info = await send();
        expect(info.messageId).toBe('<id@test>');
        expect(mockTransports).toHaveLength(2);
        expect(mockTransports[1].config.service).toBe('gmail');
        expect(mockTransports[1].verify).toHaveBeenCalledTimes(1);
        expect(mockTransports[1].sendMail.mock.calls[0][0].from.address).toBe('gmail-account@gmail.com');
        expect(logger.error).toHaveBeenCalledWith('Error sending email', expect.objectContaining({ via: 'smtp.ionos.com', code: 'EAUTH', responseCode: 535 }));
        expect(logger.info.mock.calls[0][1].via).toBe('gmail (fallback)');
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('TRYING GMAIL INSTEAD'));
    });
    it('SMTP_FALLBACK_TO_GMAIL=false turns the fallback off', async () => {
        setSmtp({ SMTP_FALLBACK_TO_GMAIL: 'false' });
        nodemailer.createTransport.mockImplementationOnce((config) => {
            const transport = { config, verify: jest.fn(), sendMail: jest.fn().mockRejectedValue(new Error('refused')) };
            mockTransports.push(transport);
            return transport;
        });
        await expect(send()).rejects.toThrow('refused');
        expect(mockTransports).toHaveLength(1);
    });
    it('if both fail, the caller gets the error and both failures are logged', async () => {
        setSmtp();
        nodemailer.createTransport.mockImplementation(() => ({
            verify: jest.fn().mockRejectedValue(new Error('gmail down')),
            sendMail: jest.fn().mockRejectedValue(new Error('ionos down')),
        }));
        await expect(send()).rejects.toThrow('gmail down');
        const vias = logger.error.mock.calls.map((call) => call[1].via);
        expect(vias).toEqual(['smtp.ionos.com', 'gmail (fallback)']);
        nodemailer.createTransport.mockReset();
    });
});
