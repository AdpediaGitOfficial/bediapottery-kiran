"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmail = exports.POTTERY_MAIL_NAME = void 0;
const nodemailer_1 = __importDefault(require("nodemailer"));
const logger_1 = __importDefault(require("../config/logger"));
const configKeys_1 = __importDefault(require("../configKeys"));
/**
 * Sender name for Bedia Pottery's own emails. Pottery and Prive bookings share
 * one Stripe webhook, so a pottery email can be sent from the Prive
 * deployment, whose MAIL_NAME reads "Bediaprive".
 */
exports.POTTERY_MAIL_NAME = process.env.POTTERY_MAIL_NAME || 'Bediapottery';
// export const sendEmail = async (
//   to: string,
//   subject: string,
//   text: string,
//   html?: string,
//   attachments?: Attachment[],
// ) => {
//   const transporter = nodemailer.createTransport({
//     service: 'gmail',
//     auth: {
//       user: configKeys.CLIENT_MAIL,
//       pass: configKeys.CLIENT_PASSWORD,
//     },
//     socketTimeout: 60000,
//   });
//   const mailOptions = {
//     from: `Bediapottery <${configKeys.CLIENT_MAIL}>`,
//     to,
//     subject,
//     text,
//     html,
//     attachments,
//     headers: {
//       'List-Unsubscribe': `<mailto:${configKeys.CLIENT_MAIL}?subject=unsubscribe>`,
//       'X-Priority': '3 (Normal)',
//       'X-Mailer': 'Nodemailer',
//     },
//   };
//   try {
//     const info = await transporter.sendMail(mailOptions);
//     logger.info(`Mail sent successfully to ${to}`);
//     return info;
//   } catch (error) {
//     logger.error('Error sending email:', error);
//     throw error;
//   }
// };
/**
 * Where mail is sent from. When SMTP_HOST, SMTP_USER and SMTP_PASSWORD are all set,
 * mail goes through that mail server (the IONOS mailbox, e.g. smtp.ionos.com on
 * port 587, or 465 for SSL). Otherwise, or if they are only partly set, it goes
 * through Gmail exactly as before.
 */
const smtpSettings = () => {
    const host = (process.env.SMTP_HOST || '').trim();
    const user = (process.env.SMTP_USER || '').trim();
    const pass = process.env.SMTP_PASSWORD || '';
    if (!host && !user && !pass)
        return null;
    if (!host || !user || !pass) {
        console.warn('SMTP settings are incomplete (SMTP_HOST, SMTP_USER and SMTP_PASSWORD are all needed); sending through Gmail.');
        return null;
    }
    const port = Number(process.env.SMTP_PORT) || 587;
    return { host, port, user, pass, secure: port === 465 };
};
exports.smtpSettings = smtpSettings;
const createGmailTransporter = () => nodemailer_1.default.createTransport({
    service: 'gmail',
    auth: {
        user: configKeys_1.default.CLIENT_MAIL,
        pass: configKeys_1.default.CLIENT_PASSWORD,
    },
    socketTimeout: 60000,
    logger: true,
    debug: true,
});
const createSmtpTransporter = ({ host, port, secure, user, pass }) => nodemailer_1.default.createTransport({
    host,
    port,
    secure, // true for 465 (SSL); 587 upgrades the connection itself (STARTTLS)
    auth: { user, pass },
    // A mail server that is down must not hold up a booking for minutes.
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
    logger: true,
    debug: true,
});
/**
 * Writes down why a send failed. Handing the Error straight to winston's json
 * format drops `code` and `response`, which are the fields that say why the
 * server refused it.
 */
const logSendError = (error, { to, subject, via }) => {
    console.error('================ EMAIL ERROR ================');
    console.error('TO:', to);
    console.error('SUBJECT:', subject);
    console.error('VIA:', via);
    console.error('ERROR MESSAGE:', error?.message);
    console.error('ERROR CODE:', error?.code);
    console.error('ERROR COMMAND:', error?.command);
    console.error('FULL ERROR:', error);
    console.error('================ EMAIL ERROR END ================');
    logger_1.default.error('Error sending email', {
        to,
        subject,
        via,
        errorMessage: error?.message,
        code: error?.code,
        command: error?.command,
        responseCode: error?.responseCode,
        smtpResponse: error?.response,
    });
};
const sendEmail = async (to, subject, text, html, attachments, cc, options = {}) => {
    console.log('================ EMAIL START ================');
    console.log('TO:', to);
    console.log('SUBJECT:', subject);
    console.log('CLIENT_MAIL:', configKeys_1.default.CLIENT_MAIL);
    console.log('CLIENT_PASSWORD:', configKeys_1.default.CLIENT_PASSWORD ? 'CONFIGURED' : 'MISSING');
    const smtp = smtpSettings();
    /** One attempt through one transporter; `via` names it in the log. */
    const deliver = async ({ transporter, via, fromAddress, unsubscribeAddress, verify }) => {
        if (verify) {
            console.log('Verifying SMTP connection...');
            await transporter.verify();
            console.log('SMTP CONNECTION SUCCESSFUL');
        }
        const mailOptions = {
            from: {
                name: options.fromName || process.env.MAIL_NAME,
                address: fromAddress,
            },
            to,
            cc,
            subject,
            text,
            html,
            attachments,
            headers: {
                'List-Unsubscribe': `<mailto:${unsubscribeAddress}?subject=unsubscribe>`,
                'X-Priority': '3 (Normal)',
                'X-Mailer': 'Nodemailer',
            },
        };
        console.log(`Sending email via ${via}...`);
        const info = await transporter.sendMail(mailOptions);
        console.log('EMAIL SENT SUCCESSFULLY');
        console.log('VIA:', via);
        console.log('MESSAGE ID:', info.messageId);
        console.log('ACCEPTED:', info.accepted);
        console.log('REJECTED:', info.rejected);
        console.log('RESPONSE:', info.response);
        /**
         * `accepted`/`rejected` are the part that says whether this recipient
         * actually got a message - a 250 response on its own does not.
         */
        logger_1.default.info(`Mail sent successfully to ${to}`, {
            messageId: info.messageId,
            accepted: info.accepted,
            rejected: info.rejected,
            envelopeFrom: info?.envelope?.from,
            response: info.response,
            via,
        });
        console.log('================ EMAIL END ================');
        return info;
    };
    if (smtp) {
        const fromAddress = process.env.MAIL_FROM || smtp.user;
        if (fromAddress.toLowerCase() !== smtp.user.toLowerCase()) {
            // Most mail servers refuse a sender that is not the mailbox that logged in.
            console.warn(`MAIL_FROM (${fromAddress}) is not the SMTP mailbox (${smtp.user}); the mail server may refuse it.`);
        }
        try {
            return await deliver({
                transporter: createSmtpTransporter(smtp),
                via: smtp.host,
                fromAddress,
                unsubscribeAddress: fromAddress,
                verify: false, // the send itself reports a bad login; a check first is a second login
            });
        }
        catch (smtpError) {
            logSendError(smtpError, { to, subject, via: smtp.host });
            if (String(process.env.SMTP_FALLBACK_TO_GMAIL).toLowerCase() === 'false') {
                throw smtpError;
            }
            console.error(`SENDING THROUGH ${smtp.host} FAILED, TRYING GMAIL INSTEAD`);
        }
        try {
            return await deliver({
                transporter: createGmailTransporter(),
                via: 'gmail (fallback)',
                // Gmail only sends as the account that logged in.
                fromAddress: configKeys_1.default.CLIENT_MAIL || process.env.MAIL_FROM,
                unsubscribeAddress: configKeys_1.default.CLIENT_MAIL,
                verify: true,
            });
        }
        catch (gmailError) {
            logSendError(gmailError, { to, subject, via: 'gmail (fallback)' });
            throw gmailError;
        }
    }
    try {
        return await deliver({
            transporter: createGmailTransporter(),
            via: 'gmail',
            fromAddress: process.env.MAIL_FROM,
            unsubscribeAddress: configKeys_1.default.CLIENT_MAIL,
            verify: true,
        });
    }
    catch (error) {
        logSendError(error, { to, subject, via: 'gmail' });
        throw error;
    }
};
exports.sendEmail = sendEmail;
