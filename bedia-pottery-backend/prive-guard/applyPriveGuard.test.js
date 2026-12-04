"use strict";
/**
 * The one-time patch for the main (Privé) app's Stripe webhook. What matters: it
 * edits only the one right spot, refuses when unsure, is harmless run twice, and
 * the guard it adds does what it says — pottery-site orders are skipped before
 * anything is marked paid, Privé orders go on exactly as before.
 */
const { addGuard, GUARD_LINES, MARKER, ANCHOR } = require('./apply-prive-guard');

const webhookSource = (eol = '\n') =>
    [
        'const stripeWebhookController = async (req, res) => {',
        '    try {',
        '        if (event.type === \'payment_intent.succeeded\') {',
        '            const orderId = paymentIntent.metadata?.orderId;',
        `            ${ANCHOR}`,
        '            // instead of re-fetching the same order multiple times.',
        '            const order = await (0, workshopRepo_1.updateOrderPaymentStatus)(orderId, {});',
        '        }',
        '    } catch (e) {}',
        '};',
    ].join(eol);

describe('applying the patch', () => {
    it('adds the guard right before the order is marked paid', () => {
        const { source } = addGuard(webhookSource());
        expect(source).toContain(MARKER);
        expect(source.indexOf(MARKER)).toBeLessThan(source.indexOf('updateOrderPaymentStatus)(orderId'));
        // the guard lines up with the code around it
        expect(source).toContain(`\n            // ${MARKER}`);
        // nothing else was removed
        expect(source).toContain('const order = await (0, workshopRepo_1.updateOrderPaymentStatus)(orderId, {});');
    });
    it('the patched file is still valid JavaScript', () => {
        const { source } = addGuard(webhookSource());
        expect(() => new Function(`return async function(){${source}}`)).not.toThrow();
    });
    it('keeps Windows line endings when the file uses them', () => {
        const { source } = addGuard(webhookSource('\r\n'));
        expect(source.includes('\n') && source.replace(/\r\n/g, '').includes('\n')).toBe(false);
    });
    it('running it twice changes nothing the second time', () => {
        const once = addGuard(webhookSource()).source;
        expect(addGuard(once)).toEqual({ already: true });
    });
    it('refuses when the spot is not there', () => {
        expect(addGuard('const x = 1;').error).toMatch(/not found/);
    });
    it('refuses when the spot is found more than once', () => {
        const twice = `${webhookSource()}\n${webhookSource()}`;
        expect(addGuard(twice).error).toMatch(/more than once/);
    });
});

describe('the guard itself', () => {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const run = async ({ order, bookings }) => {
        const workshopRepo_1 = {
            getOrderByIdRepo: jest.fn().mockResolvedValue(order),
            getBookingsByIdsRepo: jest.fn().mockResolvedValue(bookings),
        };
        const res = { json: jest.fn((body) => body) };
        const markPaid = jest.fn();
        const body = `${GUARD_LINES.join('\n')}\nmarkPaid(); return 'continued';`;
        const result = await new AsyncFunction('workshopRepo_1', 'orderId', 'res', 'markPaid', 'console', body)(
            workshopRepo_1,
            'ord1',
            res,
            markPaid,
            { log: () => undefined },
        );
        return { result, res, markPaid, workshopRepo_1 };
    };
    const orderWith = (...ids) => ({ items: ids.map((id) => ({ bookingId: id })) });

    it.each(['pottery', 'events', 'gift'])('a %s order is skipped before anything is marked paid', async (type) => {
        const { result, res, markPaid } = await run({ order: orderWith('b1'), bookings: [{ bookingType: type }] });
        expect(result).toEqual({ received: true });
        expect(res.json).toHaveBeenCalledWith({ received: true });
        expect(markPaid).not.toHaveBeenCalled();
    });
    it('a cart mixing a gift with a Privé booking is skipped (the pottery app owns it)', async () => {
        const { markPaid } = await run({ order: orderWith('b1', 'b2'), bookings: [{ bookingType: 'prive' }, { bookingType: 'gift' }] });
        expect(markPaid).not.toHaveBeenCalled();
    });
    it('a Privé order goes on exactly as before', async () => {
        const { result, markPaid } = await run({ order: orderWith('b1'), bookings: [{ bookingType: 'prive' }] });
        expect(result).toBe('continued');
        expect(markPaid).toHaveBeenCalledTimes(1);
    });
    it('reads booking ids whether or not the order populated them', async () => {
        const { workshopRepo_1 } = await run({
            order: { items: [{ bookingId: { _id: 'b1' } }, { bookingId: 'b2' }] },
            bookings: [{ bookingType: 'prive' }],
        });
        expect(workshopRepo_1.getBookingsByIdsRepo).toHaveBeenCalledWith(['b1', 'b2']);
    });
    it('an unknown or deleted order goes on as before (the existing code reports it)', async () => {
        const { result, markPaid, workshopRepo_1 } = await run({ order: null, bookings: [] });
        expect(result).toBe('continued');
        expect(markPaid).toHaveBeenCalledTimes(1);
        expect(workshopRepo_1.getBookingsByIdsRepo).not.toHaveBeenCalled();
    });
});
