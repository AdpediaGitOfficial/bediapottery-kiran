"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendGiftRedeemedNotifications = exports.sendGiftRedeemedBuyerMail = exports.sendGiftRedeemedAdminMail = exports.buildGiftRedeemedBuyerHtml = exports.buildGiftRedeemedAdminHtml = exports.adminAlertRecipients = void 0;
/**
 * What the studio and the buyer are told when a gift voucher is redeemed.
 *
 *  - The RECIPIENT already gets the booking confirmation (see
 *    `sendWorkshopBookingConfirmationMail`); it shows nothing about the buyer.
 *  - The BUYER gets a short "your gift was redeemed" note. It names the recipient by
 *    first name only: the recipient's phone, email, address and session time stay
 *    private.
 *  - The STUDIO (CC_EMAIL, plus REDEMPTION_ALERT_EMAIL if set) gets the full picture:
 *    who redeemed, what was booked, the voucher and the sale it came from. It is the
 *    internal record that a voucher was used, a workshop was booked and nothing more
 *    is due.
 *
 * Every function here swallows its own errors and logs them: a mail problem must
 * never reach the customer who just redeemed.
 */
const mailService_1 = require("./mailService");
const logger_1 = __importDefault(require("../config/logger"));
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** "Sonia", or "Sonia Khan"; a placeholder surname ("-") is left out. */
const fullName = (person) => [person?.firstName, person?.lastName]
    .map((part) => String(part ?? '').trim())
    .filter((part) => part && part !== '-')
    .join(' ');
const firstNameOf = (person) => {
    const first = String(person?.firstName ?? '').trim();
    return first && first !== '-' ? first : '';
};
const formatDay = (value) => {
    if (!value)
        return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return String(value);
    return date.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
    });
};
/** "22 December 2026", in Dubai time. */
const formatPlainDate = (value) => {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime()))
        return '';
    return date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    });
};
const money = (amount, currency) => `${currency || 'AED'} ${(Number(amount) || 0).toFixed(2)}`;
const guestsText = (item) => {
    const adults = Number(item?.adult) || 0;
    const kids = Number(item?.child) || 0;
    if (adults + kids > 0) {
        const parts = [];
        if (adults > 0)
            parts.push(`${adults} ${adults === 1 ? 'Adult' : 'Adults'}`);
        if (kids > 0)
            parts.push(`${kids} ${kids === 1 ? 'Kid' : 'Kids'}`);
        return parts.join(', ');
    }
    const people = Number(item?.people) || 0;
    return `${people} ${people === 1 ? 'Guest' : 'Guests'}`;
};
/**
 * The addresses that get the studio's alert: CC_EMAIL, plus anything in
 * REDEMPTION_ALERT_EMAIL (comma or semicolon separated). No duplicates.
 */
const adminAlertRecipients = () => {
    const seen = new Set();
    const list = [];
    for (const raw of [process.env.CC_EMAIL, process.env.REDEMPTION_ALERT_EMAIL]) {
        for (const part of String(raw ?? '').split(/[,;\s]+/)) {
            const address = part.trim();
            if (!address || !address.includes('@'))
                continue;
            const key = address.toLowerCase();
            if (seen.has(key))
                continue;
            seen.add(key);
            list.push(address);
        }
    }
    return list;
};
exports.adminAlertRecipients = adminAlertRecipients;
/** Where the studio opens the new booking, when the dashboard address is configured. */
const dashboardBookingLink = (bookingId) => {
    const base = String(process.env.DASHBOARD_BASE_URL ?? '').trim().replace(/\/+$/, '');
    if (!base || !bookingId)
        return '';
    return `${base}/admin/booking-detail/${bookingId}`;
};
const row = (label, value, { strong = false, breakAll = false } = {}) => `
                <tr>
                  <td width="42%" class="row-label text-strong" style="padding:3px 15px 3px 0;color:#000000;vertical-align:top;">${escapeHtml(label)}</td>
                  <td align="left" class="row-value text-strong" style="word-break:${breakAll ? 'break-all' : 'break-word'};padding:3px 0;color:#000000;font-weight:${strong ? 700 : 500};vertical-align:top;">${escapeHtml(value)}</td>
                </tr>`;
const section = (heading, rowsHtml) => `
          <tr>
            <td style="padding:6px 0 0 0;">
              <div class="hr" style="border-top:1px solid #e5e7eb;font-size:1px;line-height:1px;height:1px;">&nbsp;</div>
            </td>
          </tr>
          <tr>
            <td class="px" style="padding:10px 30px 8px 30px;">
              <p class="text-strong" style="margin:0 0 8px 0;font-size:13px;font-weight:600;color:#000000;text-transform:uppercase;letter-spacing:0.5px;">${escapeHtml(heading)}</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;line-height:1.4;">${rowsHtml}
              </table>
            </td>
          </tr>`;
/**
 * The same frame as the booking confirmation: logo, headline, sections, footer, with
 * its light and dark styles. `intro` is plain text; `sections` is ready-made HTML.
 */
const renderFrame = ({ title, preheader, greeting, intro, sections, note, button }) => {
    const base = process.env.BASE_URL;
    const logoUrl = `${base}/uploads/logo/logo.png`;
    const logoIconUrl = `${base}/uploads/logo/BP_ICON_email.png?v=1`;
    const logoIconDarkUrl = `${base}/uploads/logo/pottery-icon-dark.svg?v=2`;
    const logoDarkUrl = `${base}/uploads/logo/bediapottery-logo-dark.svg?v=6`;
    const noteBlock = note
        ? `
          <tr>
            <td class="px" style="padding:6px 30px 12px 30px;">
              <div class="text-strong" style="border-left:3px solid #0d463d;background-color:#f1efe8;padding:10px 14px;font-size:14px;line-height:1.5;color:#000000;">${escapeHtml(note)}</div>
            </td>
          </tr>`
        : '';
    const buttonBlock = button
        ? `
          <tr>
            <td class="px" style="padding:6px 30px 16px 30px;">
              <a href="${escapeHtml(button.url)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:13px;font-weight:600;letter-spacing:0.3px;">${escapeHtml(button.label)}</a>
            </td>
          </tr>`
        : '';
    return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(title)}</title>
  <style>
    html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #ffffff; }
    * { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; line-height: 100%; }
    a { text-decoration: none; }
    .dark-img { display: none; }

    @media only screen and (max-width: 600px) {
      .main-card { width: 100% !important; max-width: 100% !important; }
      .px { padding-left: 16px !important; padding-right: 16px !important; }
      .title { font-size: 20px !important; }
      .row-label, .row-value { font-size: 13px !important; }
      .logo-icon { height: 38px !important; }
    }

    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: #0b0f0d !important; }
      .main-card { background-color: #11201c !important; }
      .text-strong { color: #f4f5f3 !important; }
      .hr { border-top-color: #2c3a35 !important; }
      .light-img { display: none !important; }
      .dark-img { display: block !important; max-height: none !important; overflow: visible !important; line-height: inherit !important; font-size: inherit !important; }
      .dark-img img { filter: none !important; -webkit-filter: none !important; forced-color-adjust: none !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">

  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#fbfaf5;">
    ${escapeHtml(preheader)}
  </div>

  <table role="presentation" class="email-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;margin:0;padding:0;">
    <tr>
      <td align="center" style="padding:0;">
        <table role="presentation" width="100%" class="main-card" style="max-width:540px;width:100%;background-color:#fbfaf5;margin:0 auto;padding:0;" cellpadding="0" cellspacing="0" border="0">

          <!-- Logo -->
          <tr>
            <td align="left" class="px" style="padding:15px 30px 10px 30px;">
              <img src="${logoIconUrl}" alt="Bedia Pottery" class="logo-icon light-img" style="height:45px;width:auto;display:block;border:0;outline:none;" />
              <!--[if !mso]><!-->
              <div class="dark-img" style="display:none;mso-hide:all;overflow:hidden;max-height:0;font-size:0;line-height:0;">
                <img src="${logoIconDarkUrl}" alt="Bedia Pottery" class="logo-icon" style="height:45px;width:auto;display:block;border:0;outline:none;filter:none;-webkit-filter:none;" />
              </div>
              <!--<![endif]-->
            </td>
          </tr>

          <tr>
            <td style="padding:0 0 10px 0;">
              <div class="hr" style="border-top:1px solid #e5e7eb;font-size:1px;line-height:1px;height:1px;">&nbsp;</div>
            </td>
          </tr>

          <!-- Greeting -->
          <tr>
            <td class="px text-strong" style="padding:0 30px 10px 30px;font-size:15px;color:#000000;font-weight:400;">
              ${escapeHtml(greeting)}
            </td>
          </tr>

          <!-- Headline -->
          <tr>
            <td class="px" style="padding:0 30px 12px 30px;">
              <h1 class="title text-strong" style="color:#000000;margin:0;font-size:22px;font-weight:600;letter-spacing:-0.4px;line-height:1.2;">
                ${escapeHtml(title)}
              </h1>
            </td>
          </tr>

          <!-- Intro -->
          <tr>
            <td class="px text-strong" style="padding:0 30px 14px 30px;font-size:14px;line-height:1.5;color:#000000;">
              ${intro}
            </td>
          </tr>
${sections}${noteBlock}${buttonBlock}
          <tr>
            <td style="padding:0 0 6px 0;">
              <div class="hr" style="border-top:1px solid #e5e7eb;font-size:1px;line-height:1px;height:1px;">&nbsp;</div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="px" style="padding:4px 30px 14px 30px;">
              <img src="${logoUrl}" alt="Bedia Pottery" class="light-img" style="height:20px;width:auto;display:block;border:0;" />
              <!--[if !mso]><!-->
              <div class="dark-img" style="display:none;mso-hide:all;overflow:hidden;max-height:0;font-size:0;line-height:0;">
                <img src="${logoDarkUrl}" alt="Bedia Pottery" style="height:20px;width:auto;display:block;border:0;filter:none;-webkit-filter:none;" />
              </div>
              <!--<![endif]-->
            </td>
          </tr>

          <tr>
            <td style="background-color:#0d463d;height:30px;font-size:1px;line-height:1px;">&nbsp;</td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};
const buildGiftRedeemedBuyerHtml = ({ purchase, session, workshop, voucherCode, redeemedOn }) => {
    const recipientFirst = firstNameOf(session?.customer);
    const who = recipientFirst || 'your recipient';
    const rows = [
        row('Voucher Code', voucherCode, { strong: true }),
        row('Reference', purchase?.bookingNumber),
        row('Workshop', workshop?.title),
        row('Redeemed on', formatPlainDate(redeemedOn)),
    ].join('');
    return renderFrame({
        title: 'Your gift has been redeemed',
        preheader: `${who} has redeemed your Bedia Pottery gift voucher and booked their workshop.`,
        greeting: `Dear ${firstNameOf(purchase?.customer) || 'Customer'},`,
        intro: `Good news: <strong>${escapeHtml(who)}</strong> has redeemed the gift voucher you gave and has booked their workshop.`,
        sections: section('Your gift', rows),
        note: 'Nothing more to pay. The voucher covers the whole experience, and the recipient has received their own confirmation.',
    });
};
exports.buildGiftRedeemedBuyerHtml = buildGiftRedeemedBuyerHtml;
const buildGiftRedeemedAdminHtml = ({ purchase, session, workshop, slot, voucherCode }) => {
    const currency = session?.currency || purchase?.currency;
    const items = Array.isArray(session?.items) ? session.items : [];
    const packageRows = items
        .map((item) => row(item.optionTitle || 'Package', guestsText(item)))
        .join('');
    const slotText = slot?.startTime && slot?.endTime ? `${slot.startTime} - ${slot.endTime}` : session?.startTime ? `${session.startTime} - ${session.endTime}` : '';
    const booking = [
        row('New booking no.', session?.bookingNumber, { strong: true }),
        row('Workshop', workshop?.title),
        packageRows,
        row('Date', formatDay(session?.bookingDate)),
        row('Time', slotText),
        row('Guests', session?.totalPeople),
        row('Amount', `${money(0, currency)} - paid by voucher (value ${money(purchase?.grandTotal, purchase?.currency)})`, { strong: true }),
    ].join('');
    const customer = session?.customer || {};
    const redeemer = [
        row('Name', fullName(customer)),
        row('Phone', customer.phone),
        row('Email', customer.email, { breakAll: true }),
        customer.address ? row('Address', customer.address) : '',
    ].join('');
    const buyerPerson = purchase?.customer || {};
    const voucher = [
        row('Voucher code', voucherCode, { strong: true }),
        row('Sale reference', purchase?.bookingNumber),
        purchase?.giftValidity ? row('Valid until', formatPlainDate(purchase.giftValidity)) : '',
        row('Bought by', fullName(buyerPerson)),
        row('Buyer phone', buyerPerson.phone),
        row('Buyer email', buyerPerson.email, { breakAll: true }),
    ].join('');
    const link = dashboardBookingLink(session?._id);
    return renderFrame({
        title: 'Voucher redeemed - workshop booked',
        preheader: `Voucher ${voucherCode} was redeemed. A workshop booking was created. No further payment is due.`,
        greeting: 'Internal notice',
        intro: 'A gift voucher was redeemed and a workshop booking was created. <strong>No further payment is due.</strong>',
        sections: section('Booking', booking) +
            section('Redeemed by (as they typed it)', redeemer) +
            section('Voucher and original sale', voucher),
        button: link ? { label: 'Open booking in dashboard', url: link } : undefined,
    });
};
exports.buildGiftRedeemedAdminHtml = buildGiftRedeemedAdminHtml;
/** The studio's alert. Returns true when it was sent. */
const sendGiftRedeemedAdminMail = async (input) => {
    const voucherCode = input.voucherCode;
    try {
        const recipients = (0, exports.adminAlertRecipients)();
        if (recipients.length === 0) {
            logger_1.default.warn('GIFT VOUCHER REDEEMED: no admin alert recipient (set CC_EMAIL or REDEMPTION_ALERT_EMAIL)', { voucherCode });
            return false;
        }
        await (0, mailService_1.sendEmail)(recipients.join(', '), `Voucher redeemed - workshop booked - ${voucherCode}`, 'Voucher redeemed - workshop booked', (0, exports.buildGiftRedeemedAdminHtml)(input), undefined, undefined, { fromName: mailService_1.POTTERY_MAIL_NAME });
        return true;
    }
    catch (error) {
        logger_1.default.error('GIFT VOUCHER REDEEMED ADMIN ALERT FAILED', {
            voucherCode,
            bookingNumber: input.session?.bookingNumber,
            errorMessage: error?.message,
        });
        return false;
    }
};
exports.sendGiftRedeemedAdminMail = sendGiftRedeemedAdminMail;
/**
 * The buyer's note. Skipped, with a log line, when the buyer has no email or is the
 * person who redeemed (who already has the confirmation). Returns true when sent.
 */
const sendGiftRedeemedBuyerMail = async (input) => {
    const voucherCode = input.voucherCode;
    try {
        const buyerEmail = String(input.purchase?.customer?.email ?? '').trim();
        const redeemerEmail = String(input.session?.customer?.email ?? '').trim();
        if (!buyerEmail) {
            logger_1.default.info('GIFT VOUCHER REDEEMED: buyer has no email, buyer note skipped', { voucherCode });
            return false;
        }
        if (buyerEmail.toLowerCase() === redeemerEmail.toLowerCase()) {
            logger_1.default.info('GIFT VOUCHER REDEEMED: buyer redeemed their own voucher, buyer note skipped', { voucherCode });
            return false;
        }
        await (0, mailService_1.sendEmail)(buyerEmail, 'Your gift has been redeemed - Bedia Pottery', 'Your gift has been redeemed', (0, exports.buildGiftRedeemedBuyerHtml)(input), undefined, undefined, { fromName: mailService_1.POTTERY_MAIL_NAME });
        return true;
    }
    catch (error) {
        logger_1.default.error('GIFT VOUCHER REDEEMED BUYER NOTE FAILED', {
            voucherCode,
            bookingNumber: input.purchase?.bookingNumber,
            errorMessage: error?.message,
        });
        return false;
    }
};
exports.sendGiftRedeemedBuyerMail = sendGiftRedeemedBuyerMail;
/**
 * Everything that follows a redemption besides the recipient's confirmation: one log
 * line, the studio's alert and the buyer's note, independently of each other.
 * Never throws.
 *
 * `purchase` is the voucher's own booking (the sale), `session` the booking the
 * redemption made.
 */
const sendGiftRedeemedNotifications = async ({ purchase, session, workshop, slot, voucherCode }) => {
    const redeemedOn = new Date();
    try {
        logger_1.default.info('GIFT VOUCHER REDEEMED', {
            voucherCode,
            saleReference: purchase?.bookingNumber,
            bookingNumber: session?.bookingNumber,
            workshop: workshop?.title,
            bookingDate: session?.bookingDate,
            slot: slot ? `${slot.startTime} - ${slot.endTime}` : undefined,
            guests: session?.totalPeople,
        });
        const input = { purchase, session, workshop, slot, voucherCode, redeemedOn };
        const [admin, buyer] = await Promise.all([
            (0, exports.sendGiftRedeemedAdminMail)(input),
            (0, exports.sendGiftRedeemedBuyerMail)(input),
        ]);
        return { admin, buyer };
    }
    catch (error) {
        logger_1.default.error('GIFT VOUCHER REDEEMED NOTIFICATIONS FAILED', { voucherCode, errorMessage: error?.message });
        return { admin: false, buyer: false };
    }
};
exports.sendGiftRedeemedNotifications = sendGiftRedeemedNotifications;
