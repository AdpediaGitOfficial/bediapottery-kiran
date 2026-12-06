"use strict";
const fs = require('fs');
const path = require('path');
// The role check never touches the token libraries, so stub them (keeps this test independent of env/secrets).
jest.mock('jsonwebtoken', () => ({ verify: jest.fn() }), { virtual: true });
jest.mock('../../configKeys', () => ({ __esModule: true, default: { JWT_SECRET: 'test' } }));
const { requireDashboardAdmin } = require('./authMiddleware');

const run = (user) => {
    const res = { statusCode: null, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let nextCalled = false;
    requireDashboardAdmin({ user }, res, () => { nextCalled = true; });
    return { res, nextCalled };
};

describe('requireDashboardAdmin', () => {
    test.each(['admin', 'administrator', 'Admin', 'ADMIN'])('lets role %s through', (role) => {
        const { res, nextCalled } = run({ role });
        expect(nextCalled).toBe(true);
        expect(res.statusCode).toBeNull();
    });
    test.each([undefined, null, '', 'user', 'customer', 'adminx', 'superuser'])('blocks role %p with 403', (role) => {
        const { res, nextCalled } = run({ role });
        expect(nextCalled).toBe(false);
        expect(res.statusCode).toBe(403);
    });
    test('blocks when there is no user at all', () => {
        const { res, nextCalled } = run(undefined);
        expect(nextCalled).toBe(false);
        expect(res.statusCode).toBe(403);
    });
});

describe('reschedule routes are admin-only', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../workshop/routes/workshopRoute.js'), 'utf8');
    test.each([
        "router.get('/bookings/:id/reschedule-options'",
        "router.post('/bookings/:id/reschedule'",
    ])('%s checks login, then admin role', (start) => {
        const line = src.split(/\r?\n/).find((l) => l.startsWith(start));
        expect(line).toBeDefined();
        const a = line.indexOf('userAuthMiddleware');
        const b = line.indexOf('requireDashboardAdmin');
        expect(a).toBeGreaterThan(-1);
        expect(b).toBeGreaterThan(a);
    });
});
