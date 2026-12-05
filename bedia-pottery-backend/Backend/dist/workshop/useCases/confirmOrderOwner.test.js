"use strict";
/**
 * Two apps share one database and one Stripe account: the Bedia Pottery app and the
 * main (Privé) app. Each confirms only its own orders, so a customer gets exactly
 * one confirmation email, in the design of the app they booked on.
 *
 * The repo, mail and Stripe are faked; the real ownership rule and the real use
 * case run. What matters: a Privé order is left completely untouched here (nothing
 * marked paid, no email), a pottery order is confirmed as before, and a Privé order
 * the main app never confirmed is still picked up after the grace period.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const ORDER_ID = '6a8d776872270315b88c5f01';
const BOOKING_ID = '6a8d776872270315b88c5f02';
jest.mock('../../services/workshopBookingMailService', () => ({
    sendWorkshopBookingConfirmationMail: jest.fn().mockResolvedValue(undefined),
    sendPriveBookingConfirmationMail: jest.fn().mockResolvedValue(undefined),
    sendGiftVouchersMail: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../utils/generateGiftVoucher', () => ({ generateGiftVoucher: jest.fn() }));
jest.mock('../../utils/deriveClayType', () => ({ deriveClayType: (t) => String(t || '') }));
jest.mock('../models/workshopModel', () => ({
    __esModule: true,
    default: { find: jest.fn().mockResolvedValue([]) },
}));
jest.mock('../repos/workshopRepo', () => ({
    getOrderBookingTypesRepo: jest.fn(),
    markOrderPaidIfPendingRepo: jest.fn(),
    orderExistsRepo: jest.fn().mockResolvedValue(true),
    revertOrderToPendingRepo: jest.fn().mockResolvedValue(undefined),
    updateBookingsPaymentStatusByIds: jest.fn().mockResolvedValue(undefined),
    getBookingsByIdsRepo: jest.fn(),
    updateBookingsSlotTimesByIds: jest.fn().mockResolvedValue(undefined),
    updateOrderItemsSlotTimes: jest.fn().mockResolvedValue(undefined),
    getCartByUserIdRepo: jest.fn().mockResolvedValue(null),
    clearCartRepo: jest.fn().mockResolvedValue(undefined),
}));
const workshopRepo_1 = require("../repos/workshopRepo");
const mail = require("../../services/workshopBookingMailService");
const { confirmPaidOrderUseCase } = require("./confirmPaidOrderUseCase");
const { isPotteryOrder } = require("../../utils/orderOwner");
const NOW = Date.parse('2026-12-04T10:00:00Z');
const minutesAgo = (m) => new Date(NOW - m * 60 * 1000);
const booking = (bookingType) => ({
    _id: BOOKING_ID,
    bookingType,
    workshopId: 'w1',
    slotId: 's1',
    customer: { firstName: 'Mia', email: 'mia@example.com' },
});
const arrange = (types, createdAt = minutesAgo(1)) => {
    if (createdAt === 'unknown')
        createdAt = undefined;
    workshopRepo_1.getOrderBookingTypesRepo.mockResolvedValue({ bookingTypes: types, createdAt });
    workshopRepo_1.getBookingsByIdsRepo.mockResolvedValue(types.map(booking));
    workshopRepo_1.markOrderPaidIfPendingRepo.mockResolvedValue({
        _id: ORDER_ID,
        items: [{ bookingId: BOOKING_ID }],
        subtotal: 100,
        grandTotal: 105,
        currency: 'AED',
    });
};
beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
describe('which app owns an order', () => {
    it('gift, pottery and events bookings belong to the pottery app', () => {
        expect(isPotteryOrder(['pottery'])).toBe(true);
        expect(isPotteryOrder(['events'])).toBe(true);
        expect(isPotteryOrder(['gift'])).toBe(true);
    });
    it('a cart with any pottery-site booking belongs to the pottery app', () => {
        expect(isPotteryOrder(['prive', 'gift'])).toBe(true);
    });
    it('anything else, or nothing known, belongs to the main app', () => {
        expect(isPotteryOrder(['prive'])).toBe(false);
        expect(isPotteryOrder([])).toBe(false);
        expect(isPotteryOrder(undefined)).toBe(false);
    });
});
describe('a pottery order', () => {
    it('is confirmed and gets the pottery email', async () => {
        arrange(['pottery']);
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1')).resolves.toBe('confirmed');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).toHaveBeenCalledTimes(1);
        expect(mail.sendWorkshopBookingConfirmationMail).toHaveBeenCalledTimes(1);
        expect(mail.sendPriveBookingConfirmationMail).not.toHaveBeenCalled();
    });
    it('an events order is confirmed as well', async () => {
        arrange(['events']);
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1')).resolves.toBe('confirmed');
        expect(mail.sendWorkshopBookingConfirmationMail).toHaveBeenCalledTimes(1);
    });
});
describe('a main-app (Privé) order', () => {
    it('from the webhook is left completely untouched: nothing marked paid, no email', async () => {
        arrange(['prive']);
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1')).resolves.toBe('other-app');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).not.toHaveBeenCalled();
        expect(workshopRepo_1.updateBookingsPaymentStatusByIds).not.toHaveBeenCalled();
        expect(mail.sendPriveBookingConfirmationMail).not.toHaveBeenCalled();
        expect(mail.sendWorkshopBookingConfirmationMail).not.toHaveBeenCalled();
    });
    it('is left to the main app during the grace period of the payment check', async () => {
        arrange(['prive'], minutesAgo(5));
        const grace = 15 * 60 * 1000;
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1', { otherAppGraceMs: grace, now: NOW })).resolves.toBe('other-app');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).not.toHaveBeenCalled();
    });
    it('still gets confirmed by the payment check once the grace period is over (main app never did)', async () => {
        arrange(['prive'], minutesAgo(20));
        const grace = 15 * 60 * 1000;
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1', { otherAppGraceMs: grace, now: NOW })).resolves.toBe('confirmed');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).toHaveBeenCalledTimes(1);
        expect(mail.sendPriveBookingConfirmationMail).toHaveBeenCalledTimes(1);
    });
    it('an order whose age is unknown is treated as recent and left alone', async () => {
        arrange(['prive'], 'unknown');
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1', { otherAppGraceMs: 1000, now: NOW })).resolves.toBe('other-app');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).not.toHaveBeenCalled();
    });
});
describe('a payment labelled as Bedia Pottery in Stripe', () => {
    it('is ours even when its bookings look like main-app ones, and is confirmed at once', async () => {
        arrange(['prive'], minutesAgo(1));
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1', { labelled: true })).resolves.toBe('confirmed');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).toHaveBeenCalledTimes(1);
        expect(mail.sendPriveBookingConfirmationMail).toHaveBeenCalledTimes(1);
    });
    it('a payment without the label is judged by its bookings, as before', async () => {
        arrange(['prive'], minutesAgo(1));
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1', { labelled: false })).resolves.toBe('other-app');
        expect(workshopRepo_1.markOrderPaidIfPendingRepo).not.toHaveBeenCalled();
    });
});
describe('the label', () => {
    const { isLabelledPotteryPayment, APP_LABEL } = require("../../utils/orderOwner");
    it('is bediapottery', () => {
        expect(APP_LABEL).toBe('bediapottery');
    });
    it('is recognised on payment metadata, and only that exact value', () => {
        expect(isLabelledPotteryPayment({ orderId: 'x', app: 'bediapottery' })).toBe(true);
        expect(isLabelledPotteryPayment({ orderId: 'x' })).toBe(false);
        expect(isLabelledPotteryPayment({ app: 'bediaprive' })).toBe(false);
        expect(isLabelledPotteryPayment(undefined)).toBe(false);
        expect(isLabelledPotteryPayment(null)).toBe(false);
    });
});
describe('an order that does not exist', () => {
    it('still reports a missing order as an error', async () => {
        workshopRepo_1.getOrderBookingTypesRepo.mockResolvedValue(null);
        workshopRepo_1.markOrderPaidIfPendingRepo.mockResolvedValue(null);
        workshopRepo_1.orderExistsRepo.mockResolvedValue(false);
        await expect(confirmPaidOrderUseCase(ORDER_ID, 'pi_1')).rejects.toThrow('Order not found');
    });
});
