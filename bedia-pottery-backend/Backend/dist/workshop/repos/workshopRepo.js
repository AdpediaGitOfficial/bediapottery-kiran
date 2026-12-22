"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.trackingTokenExistsRepo = exports.countTrackedBookingsByStatusRepo = exports.findActiveTrackedBookingsRepo = exports.getBookingByTrackingTokenRepo = exports.getBookingForTrackingRepo = exports.softDeleteBookings = exports.countDeletableBookings = exports.buildDeletableBookingsQuery = exports.fetchPotteryWorkshopCapacity = exports.redeemGiftBookingRepo = exports.getBookingByVoucherCodeRepo = exports.getGiftBookingByIdRepo = exports.getBookingsByIdsRepo = exports.clearCartRepo = exports.removeCartItemsByIndexRepo = exports.getCartByUserIdRepo = exports.createCartRepo = exports.fetchWorkshopBookingById = exports.getAllWorkshopBookings = exports.updateOrderItemsSlotTimes = exports.updateBookingsSlotTimesByIds = exports.updateBookingsPaymentStatusByIds = exports.getOrderByIdRepo = exports.updateOrderPaymentStatus = exports.createWorkshopOrderRepo = exports.createWorkshopBookingRepo = exports.getWorkshopByIdRepo = exports.fetchPotteryWorkshopAvailability = exports.fetchWorkshopAvailability = exports.createWorkshop = exports.updateWorkshopById = exports.deleteWorkshopById = exports.fetchWorkshopBySlug = exports.fetchWorkshopById = exports.fetchAllWorkshopsForAdmin = exports.fetchHomepageWorkshops = exports.fetchWorkshopsByCategory = exports.fetchAllWorkshops = exports.getWorkshopsCount = void 0;
const objectIdParser_1 = require("../../utils/objectIdParser");
const workshopModel_1 = __importDefault(require("../models/workshopModel"));
const categoryModel_1 = __importDefault(require("../../category/models/categoryModel"));
const appError_1 = __importDefault(require("../../common/appError"));
const httpStatus_1 = require("../../common/httpStatus");
const workshopBookingModel_1 = __importDefault(require("../models/workshopBookingModel"));
const workshopOrders_1 = __importDefault(require("../models/workshopOrders"));
const mongoose_1 = __importDefault(require("mongoose"));
const bookingSearch_1 = require("../../utils/bookingSearch");
const cartModel_1 = __importDefault(require("../models/cartModel"));
const slotOverlap_1 = require("../../utils/slotOverlap");
const slotCapacity_1 = require("../../utils/slotCapacity");
const studioRules_1 = require("../../utils/studioRules");
const blockedTimes_1 = require("../../utils/blockedTimes");
const blockedTimeRepo_1 = require("../../studio/repos/blockedTimeRepo");
/**
 * How long a pending booking keeps its seats. It matches the lifetime of the
 * Stripe Checkout session (30 minutes is Stripe's own minimum), so a customer
 * can never pay after their seats have been released.
 */
const SEAT_HOLD_MINUTES = 30;
exports.SEAT_HOLD_MINUTES = SEAT_HOLD_MINUTES;
const seatHoldExpiry = (from = Date.now()) => new Date(from + SEAT_HOLD_MINUTES * 60 * 1000);
exports.seatHoldExpiry = seatHoldExpiry;
/**
 * Which bookings take seats: confirmed ones, plus pending ones whose hold has not
 * run out. Counting the pending holds is what stops two people reserving the last
 * seats at the same time. Pending bookings without a hold (anything made before
 * holds existed) take no seats, exactly as before.
 */
const seatHoldMatch = (now = new Date()) => ({
    $or: [
        { bookingStatus: { $in: ['confirmed', 'paid'] } },
        { bookingStatus: 'pending', paymentStatus: 'pending', holdExpiresAt: { $gt: now } },
    ],
});
exports.seatHoldMatch = seatHoldMatch;
/**
 * Every booking that holds studio time on a date, in any workshop: confirmed
 * bookings plus unpaid checkouts still inside their seat hold. Each comes back
 * with the start and end of its slot, so the studio rules (see `studioRules.js`)
 * can tell a regular workshop from an event and work out which ones overlap.
 * Workshops that have been switched off still count: their bookings are real.
 */
const getStudioBookingsOnDate = async (bookingDate, options = {}) => {
    const [bookings, workshops] = await Promise.all([
        workshopBookingModel_1.default
            .find({ bookingDate, ...seatHoldMatch(), isDeleted: false })
            .select('_id bookingType totalPeople slotId')
            .lean(),
        workshopModel_1.default.find({ isDeleted: false }).select('defaultSlots').lean(),
    ]);
    const slotTimes = new Map();
    for (const workshop of workshops) {
        for (const slot of workshop.defaultSlots || []) {
            slotTimes.set(String(slot._id), { startTime: slot.startTime, endTime: slot.endTime });
        }
    }
    const skip = options.excludeBookingId ? String(options.excludeBookingId) : null;
    return bookings
        .filter((booking) => String(booking._id) !== skip && slotTimes.has(String(booking.slotId)))
        .map((booking) => ({
        id: booking._id,
        type: booking.bookingType,
        people: booking.totalPeople,
        slot: slotTimes.get(String(booking.slotId)),
    }));
};
exports.getStudioBookingsOnDate = getStudioBookingsOnDate;
/**
 * Can `guests` guests book this slot on this date? `extra` lets the caller add
 * bookings that are not saved yet (the other lines of the same checkout).
 * Returns `{ available, capacity, remaining, booked, reason }`.
 */
const evaluateStudioSlot = async ({ bookingDate, slot, bookingType, guests = 0, extra = [], excludeBookingId }) => {
    // `excludeBookingId` is for moving a booking: its own seats must not count
    // against the slot it is moving to.
    const others = [...(await getStudioBookingsOnDate(bookingDate, { excludeBookingId })), ...extra];
    return (0, studioRules_1.evaluateSlot)({ type: bookingType, slot, guests, others });
};
exports.evaluateStudioSlot = evaluateStudioSlot;
/**
 * The check made again right after a booking is saved, so two checkouts that
 * arrive at the same moment cannot both keep the same time. The booking saved
 * first wins; true means this one lost.
 */
const studioBookingLostRace = async ({ bookingDate, slot, booking }) => {
    const others = await getStudioBookingsOnDate(bookingDate, { excludeBookingId: booking._id });
    return (0, studioRules_1.raceLost)({
        type: booking.bookingType,
        people: booking.totalPeople,
        id: booking._id,
        slot,
        others,
    });
};
exports.studioBookingLostRace = studioBookingLostRace;
const getWorkshopsCount = async (query) => {
    return await workshopModel_1.default.countDocuments(query);
};
exports.getWorkshopsCount = getWorkshopsCount;
const fetchAllWorkshops = async (query, skip, limit) => {
    const dbQuery = {
        ...query,
        isDeleted: false,
    };
    return await workshopModel_1.default
        .find(dbQuery)
        .populate({
        path: 'categoryId',
        select: 'title image description -_id slug',
    })
        .select({
        keyAdvantages: 0,
        overview: 0,
        imageTitle: 0,
        imageDescription: 0,
        isDeleted: 0,
        createdAt: 0,
        updatedAt: 0,
        __v: 0,
    })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();
};
exports.fetchAllWorkshops = fetchAllWorkshops;
const fetchWorkshopsByCategory = async (query, skip, limit) => {
    const workshops = await workshopModel_1.default
        .find(query)
        .select({
        keyAdvantages: 0,
        overview: 0,
        imageTitle: 0,
        imageDescription: 0,
        isDeleted: 0,
        createdAt: 0,
        updatedAt: 0,
        defaultSlots: 0,
        nonAvailabilityDates: 0,
        nonAvailabilityDays: 0,
        showOnHomepage: 0,
        __v: 0,
        isActive: 0,
        categoryId: 0,
        description: 0,
    })
        // Keep only the first option so its price can be surfaced on the card
        .slice('options', 1)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();
    return workshops.map(({ options, ...workshop }) => ({
        ...workshop,
        price: options?.[0]?.price ?? null,
        currency: options?.[0]?.currency ?? null,
    }));
};
exports.fetchWorkshopsByCategory = fetchWorkshopsByCategory;
// export const fetchWorkshopsByCategory = async (query: any, skip: number, limit: number) => {
//   return await workshopModel
//     .find(query)
//     .select({
//       keyAdvantages: 0,
//       overview: 0,
//       imageTitle: 0,
//       imageDescription: 0,
//       isDeleted: 0,
//       createdAt: 0,
//       updatedAt: 0,
//       defaultSlots: 0,
//       nonAvailabilityDates: 0,
//       nonAvailabilityDays: 0,
//       options: 0,
//       showOnHomepage: 0,
//       __v: 0,
//       isActive: 0,
//       categoryId: 0,
//       description: 0,
//     })
//     .sort({ createdAt: -1 })
//     .skip(skip)
//     .limit(limit)
//     .lean();
// };
// export const fetchHomepageWorkshops = async () => {
//   return await categoryModel.aggregate([
//     // Homepage categories
//     {
//       $match: {
//         showOnHomepage: true,
//         isDeleted: false,
//         isActive: true,
//       },
//     },
//     // Fetch child categories
//     {
//       $lookup: {
//         from: 'categories',
//         localField: '_id',
//         foreignField: 'parentId',
//         as: 'childCategories',
//       },
//     },
//     // fetch parent category
//     {
//       $lookup: {
//         from: 'categories',
//         localField: 'parentId',
//         foreignField: '_id',
//         as: 'parentCategory',
//       },
//     },
//     // Convert parent array → object
//     {
//       $addFields: {
//         parentCategory: { $arrayElemAt: ['$parentCategory', 0] },
//       },
//     },
//     // Collect category IDs (parent + children)
//     {
//       $addFields: {
//         allCategoryIds: {
//           $concatArrays: [
//             ['$_id'],
//             {
//               $map: {
//                 input: '$childCategories',
//                 as: 'child',
//                 in: '$$child._id',
//               },
//             },
//           ],
//         },
//       },
//     },
//     // Fetch workshops
//     {
//       $lookup: {
//         from: 'workshops',
//         let: { categoryIds: '$allCategoryIds' },
//         pipeline: [
//           {
//             $match: {
//               $expr: {
//                 $and: [
//                   { $in: ['$categoryId', '$$categoryIds'] },
//                   { $eq: ['$showOnHomepage', true] },
//                   { $eq: ['$isActive', true] },
//                   { $eq: ['$isDeleted', false] },
//                 ],
//               },
//             },
//           },
//           {
//             $project: {
//               _id: 1,
//               title: 1,
//               bannerImage: 1,
//               images: 1,
//               shortDescription: 1,
//               slug: 1,
//               type: 1,
//             },
//           },
//         ],
//         as: 'cards',
//       },
//     },
//     {
//       $project: {
//         _id: 1,
//         imageUrl: { $arrayElemAt: ['$image', 0] },
//         title: '$title',
//         description: '$description',
//         shortDescription: '$shortDescription',
//         parentTitle: '$parentCategory.title',
//         cards: 1,
//       },
//     },
//   ]);
// };
const fetchHomepageWorkshops = async () => {
    return await categoryModel_1.default.aggregate([
        // Homepage main categories only (child category workshops are merged into the parent's cards)
        {
            $match: {
                parentId: null,
                showOnHomepage: true,
                isDeleted: false,
                isActive: true,
            },
        },
        // Fetch child categories
        {
            $lookup: {
                from: 'categories',
                localField: '_id',
                foreignField: 'parentId',
                as: 'childCategories',
            },
        },
        // Collect category IDs (parent + children)
        {
            $addFields: {
                allCategoryIds: {
                    $concatArrays: [
                        ['$_id'],
                        {
                            $map: {
                                input: '$childCategories',
                                as: 'child',
                                in: '$$child._id',
                            },
                        },
                    ],
                },
            },
        },
        // Fetch workshops
        {
            $lookup: {
                from: 'workshops',
                let: { categoryIds: '$allCategoryIds' },
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $and: [
                                    { $in: ['$categoryId', '$$categoryIds'] },
                                    { $eq: ['$showOnHomepage', true] },
                                    { $eq: ['$isActive', true] },
                                    { $eq: ['$isDeleted', false] },
                                ],
                            },
                        },
                    },
                    // Oldest workshops first
                    { $sort: { createdAt: 1 } },
                    // Attach the workshop's own category (title, 1 image, slug)
                    {
                        $lookup: {
                            from: 'categories',
                            localField: 'categoryId',
                            foreignField: '_id',
                            as: 'category',
                        },
                    },
                    {
                        $addFields: {
                            category: { $arrayElemAt: ['$category', 0] },
                        },
                    },
                    {
                        $project: {
                            _id: 1,
                            title: 1,
                            bannerImage: 1,
                            images: 1,
                            shortDescription: 1,
                            slug: 1,
                            type: 1,
                            category: {
                                _id: '$category._id',
                                title: '$category.title',
                                slug: '$category.slug',
                                shortDescription: '$category.shortDescription',
                                image: { $arrayElemAt: ['$category.image', 0] },
                            },
                        },
                    },
                ],
                as: 'cards',
            },
        },
        {
            $project: {
                _id: 1,
                imageUrl: { $arrayElemAt: ['$image', 0] },
                title: '$title',
                description: '$description',
                shortDescription: '$shortDescription',
                cards: 1,
            },
        },
    ]);
};
exports.fetchHomepageWorkshops = fetchHomepageWorkshops;
const fetchAllWorkshopsForAdmin = async (query, skip, limit) => {
    const dbQuery = {
        ...query,
        isDeleted: false,
    };
    return await workshopModel_1.default
        .find(dbQuery)
        .populate({
        path: 'categoryId',
        select: 'title image description -_id',
    })
        .select({ isDeleted: 0, updatedAt: 0, __v: 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();
};
exports.fetchAllWorkshopsForAdmin = fetchAllWorkshopsForAdmin;
const fetchWorkshopById = async (id) => {
    const dbQuery = {
        _id: (0, objectIdParser_1.ObjectID)(id),
        isDeleted: false,
    };
    return await workshopModel_1.default
        .findOne(dbQuery)
        .populate({
        path: 'categoryId',
        select: 'title',
    })
        .select({ isDeleted: 0, updatedAt: 0, __v: 0 })
        .lean();
};
exports.fetchWorkshopById = fetchWorkshopById;
const fetchWorkshopBySlug = async (slug) => {
    const dbQuery = {
        slug: slug,
        isDeleted: false,
    };
    return await workshopModel_1.default
        .findOne(dbQuery)
        .populate({
        path: 'categoryId',
        select: 'title',
    })
        .select({ isDeleted: 0, updatedAt: 0, __v: 0 })
        .lean();
};
exports.fetchWorkshopBySlug = fetchWorkshopBySlug;
const deleteWorkshopById = async (id) => {
    const dbQuery = {
        _id: (0, objectIdParser_1.ObjectID)(id),
        isDeleted: false,
    };
    return await workshopModel_1.default.findOneAndUpdate(dbQuery, { isDeleted: true });
};
exports.deleteWorkshopById = deleteWorkshopById;
// export const updateWorkshopById = async (
//   id: string,
//   data: IWorkshopBody,
// ): Promise<IWorkshopModel | null> => {
//   const dbQuery = {
//     _id: ObjectID(id),
//     isDeleted: false,
//   };
//   return await workshopModel.findOneAndUpdate(dbQuery, data);
// };
const updateWorkshopById = async (id, data) => {
    const dbQuery = {
        _id: (0, objectIdParser_1.ObjectID)(id),
        isDeleted: false,
    };
    const existing = await workshopModel_1.default.findOne(dbQuery);
    if (!existing) {
        throw new Error('Workshop not found');
    }
    const categoryId = data.categoryId || existing.categoryId;
    // Only validate when switching false → true
    if (data.showOnHomepage === true && existing.showOnHomepage !== true) {
        const count = await getHomepageWorkshopCountByCategory(categoryId.toString());
        if (count >= 3) {
            throw new Error('Only 4 workshops per category can be shown on homepage');
        }
    }
    return await workshopModel_1.default.findOneAndUpdate(dbQuery, data, { new: true });
};
exports.updateWorkshopById = updateWorkshopById;
// export const createWorkshop = async (data: IWorkshopBody): Promise<IWorkshopModel | null> => {
//   return await workshopModel.create(data);
// };
const createWorkshop = async (data) => {
    if (data.showOnHomepage === true) {
        const count = await getHomepageWorkshopCountByCategory(data.categoryId);
        if (count >= 3) {
            throw new Error('Only 4 workshops per category can be shown on homepage');
        }
    }
    return await workshopModel_1.default.create(data);
};
exports.createWorkshop = createWorkshop;
const getHomepageWorkshopCountByCategory = async (categoryId) => {
    return workshopModel_1.default.countDocuments({
        categoryId: (0, objectIdParser_1.ObjectID)(categoryId),
        showOnHomepage: true,
        isDeleted: false,
    });
};
const fetchWorkshopAvailability = async (data) => {
    const { workshopId, bookingDate, slotId, guests, bookingType } = data;
    const MIN_BOOKING = 2;
    //  Fetch workshop
    const workshop = await workshopModel_1.default.findOne({
        _id: (0, objectIdParser_1.ObjectID)(workshopId),
        isDeleted: false,
        isActive: true,
    });
    if (!workshop) {
        throw new appError_1.default('Workshop not found', httpStatus_1.HttpStatus.NOT_FOUND);
    }
    // Check non-availability date
    if (workshop.nonAvailabilityDates.includes(bookingDate)) {
        return {
            available: false,
            reason: 'Workshop not available on this date',
        };
    }
    //Check non-availability days
    const bookingDay = new Date(bookingDate).toLocaleDateString('en-US', {
        weekday: 'long',
    });
    if (workshop.nonAvailabilityDays.includes(bookingDay)) {
        return {
            available: false,
            reason: `Workshop not available on ${bookingDay}`,
        };
    }
    //  Validate slot
    const slot = workshop.defaultSlots.find((s) => s._id.toString() === slotId);
    if (!slot) {
        throw new appError_1.default('Invalid slot selected', httpStatus_1.HttpStatus.BAD_REQUEST);
    }
    //  Closed by the studio on the dashboard's Block Slots page
    if (await (0, blockedTimeRepo_1.findBlockForSlot)(bookingDate, { startTime: slot.startTime, endTime: slot.endTime })) {
        return { available: false, isBlocked: true, reason: blockedTimes_1.SLOT_BLOCKED_REASON };
    }
    //  What the studio can still seat, by the studio rules: regular workshops share
    //  12 seats, an event needs the time completely free.
    const studio = await evaluateStudioSlot({ bookingDate, slot, bookingType, guests });
    if (studio.remaining <= 0) {
        return { available: false, reason: studio.reason || slotCapacity_1.SLOT_UNAVAILABLE_REASON };
    }
    //  Minimum booking rule
    if (guests < MIN_BOOKING) {
        return { available: false, reason: 'Minimum 2 guests required' };
    }
    //  Capacity overflow
    if (!studio.available) {
        return { available: false, reason: studio.reason };
    }
    return {
        available: true,
        isBlocked: false,
        availableCount: studio.remaining,
    };
};
exports.fetchWorkshopAvailability = fetchWorkshopAvailability;
// export const fetchPotteryWorkshopAvailability = async (data: {
//   workshopId: string;
//   bookingDate: string;
//   slotId: string;
//   guests: number;
// }) => {
//   const { workshopId, bookingDate, slotId, guests } = data;
//   const MIN_BOOKING = 1;
//   //  Fetch workshop
//   const workshop = await workshopModel.findOne({
//     _id: ObjectID(workshopId),
//     isDeleted: false,
//     isActive: true,
//   });
//   if (!workshop) {
//     throw new AppError('Workshop not found', HttpStatus.NOT_FOUND);
//   }
//   // Check non-availability date
//   if (workshop.nonAvailabilityDates.includes(bookingDate)) {
//     return {
//       available: false,
//       reason: 'Workshop not available on this date',
//     };
//   }
//   //Check non-availability days
//   const bookingDay = new Date(bookingDate).toLocaleDateString('en-US', {
//     weekday: 'long',
//   });
//   if (workshop.nonAvailabilityDays.includes(bookingDay)) {
//     return {
//       available: false,
//       reason: `Workshop not available on ${bookingDay}`,
//     };
//   }
//   //  Validate slot
//   const slot = workshop.defaultSlots.find((s: any) => s._id.toString() === slotId);
//   if (!slot) {
//     throw new AppError('Invalid slot selected', HttpStatus.BAD_REQUEST);
//   }
//   const MAX_CAPACITY = slot.capacity;
//   //  Count confirmed people
//   const aggregation = await workshopBookingModel.aggregate([
//     {
//       $match: {
//         workshopId: ObjectID(workshopId),
//         bookingDate: bookingDate,
//         slotId: ObjectID(slotId),
//         bookingStatus: { $in: ['confirmed', 'paid'] },
//         isDeleted: false,
//       },
//     },
//     {
//       $group: {
//         _id: null,
//         totalPeople: { $sum: '$totalPeople' },
//       },
//     },
//   ]);
//   const existingPeople = aggregation.length > 0 ? aggregation[0].totalPeople : 0;
//   const remainingCapacity = MAX_CAPACITY - existingPeople;
//   //  Full
//   if (remainingCapacity <= 0) {
//     return { available: false, reason: 'Slot fully booked' };
//   }
//   //  Minimum booking rule
//   if (guests < MIN_BOOKING) {
//     return { available: false, reason: 'Minimum 1 guest required' };
//   }
//   //  Capacity overflow
//   if (guests > remainingCapacity) {
//     return {
//       available: false,
//       reason: `Only ${remainingCapacity} seats remaining`,
//     };
//   }
//   return {
//     available: true,
//     availableCount: remainingCapacity,
//   };
// };
const fetchPotteryWorkshopAvailability = async (data) => {
    const { workshopId, bookingDate, slotId, guests, bookingType } = data;
    const MIN_BOOKING = 1;
    // Fetch workshop
    const workshop = await workshopModel_1.default.findOne({
        _id: (0, objectIdParser_1.ObjectID)(workshopId),
        isDeleted: false,
        isActive: true,
    });
    if (!workshop) {
        throw new appError_1.default('Workshop not found', httpStatus_1.HttpStatus.NOT_FOUND);
    }
    // Validate slot
    const slot = workshop.defaultSlots.find((s) => s._id.toString() === slotId);
    if (!slot) {
        throw new appError_1.default('Invalid slot selected', httpStatus_1.HttpStatus.BAD_REQUEST);
    }
    // The seats this kind of booking can have in total: 25 for an event, the
    // shared 12 for a regular workshop. Nothing is booked in these early returns.
    const EMPTY_SLOT_CAPACITY = (0, slotCapacity_1.isEventsBooking)(bookingType)
        ? slotCapacity_1.EXCLUSIVE_EVENT_SLOT_CAPACITY
        : slotCapacity_1.STANDARD_SLOT_CAPACITY;
    // Check non-availability date
    if (workshop.nonAvailabilityDates.includes(bookingDate)) {
        return {
            available: false,
            reason: 'Workshop not available on this date',
            totalCapacity: EMPTY_SLOT_CAPACITY,
            bookedCount: 0,
            remainingCapacity: 0,
        };
    }
    // Check non-availability day
    const bookingDay = new Date(bookingDate).toLocaleDateString('en-US', {
        weekday: 'long',
    });
    if (workshop.nonAvailabilityDays.includes(bookingDay)) {
        return {
            available: false,
            reason: `Workshop not available on ${bookingDay}`,
            totalCapacity: EMPTY_SLOT_CAPACITY,
            bookedCount: 0,
            remainingCapacity: 0,
        };
    }
    // Closed by the studio on the dashboard's Block Slots page
    if (await (0, blockedTimeRepo_1.findBlockForSlot)(bookingDate, { startTime: slot.startTime, endTime: slot.endTime })) {
        return {
            available: false,
            isBlocked: true,
            reason: blockedTimes_1.SLOT_BLOCKED_REASON,
            totalCapacity: EMPTY_SLOT_CAPACITY,
            bookedCount: 0,
            remainingCapacity: 0,
        };
    }
    // What the studio can still seat for this time, by the studio rules.
    const studio = await evaluateStudioSlot({ bookingDate, slot, bookingType, guests });
    const MAX_CAPACITY = studio.capacity;
    const bookedCount = studio.booked;
    const remainingCapacity = studio.remaining;
    // Minimum booking validation
    if (guests < MIN_BOOKING) {
        return {
            available: false,
            reason: 'Minimum 1 guest required',
            totalCapacity: MAX_CAPACITY,
            bookedCount,
            remainingCapacity,
        };
    }
    // Not bookable: taken by an event, an event needs it free, it is in the lunch
    // break, the seats are used up, or there are not enough seats left.
    if (!studio.available) {
        return {
            available: false,
            reason: studio.reason,
            totalCapacity: MAX_CAPACITY,
            bookedCount,
            remainingCapacity,
        };
    }
    // Available
    return {
        available: true,
        isBlocked: false,
        reason: null,
        totalCapacity: MAX_CAPACITY,
        bookedCount,
        remainingCapacity,
    };
};
exports.fetchPotteryWorkshopAvailability = fetchPotteryWorkshopAvailability;
const getWorkshopByIdRepo = async (workshopId) => {
    return await workshopModel_1.default.findById(workshopId);
};
exports.getWorkshopByIdRepo = getWorkshopByIdRepo;
const createWorkshopBookingRepo = async (data, session) => {
    if (session) {
        const booking = await workshopBookingModel_1.default.create([data], { session });
        return booking[0];
    }
    return await workshopBookingModel_1.default.create(data);
};
exports.createWorkshopBookingRepo = createWorkshopBookingRepo;
const createWorkshopOrderRepo = async (data, session) => {
    if (session) {
        const order = await workshopOrders_1.default.create([data], { session });
        return order[0];
    }
    return await workshopOrders_1.default.create(data);
};
exports.createWorkshopOrderRepo = createWorkshopOrderRepo;
const updateOrderPaymentStatus = async (orderId, data) => {
    const updatedOrder = await workshopOrders_1.default.findByIdAndUpdate(orderId, {
        paymentStatus: data.paymentStatus,
        paymentId: data.paymentId,
    }, { new: true });
    return updatedOrder;
};
exports.updateOrderPaymentStatus = updateOrderPaymentStatus;
/**
 * Marks an order paid only if it is not paid yet, in one atomic step. Returns the
 * updated order, or null when it was already paid (or does not exist). The Stripe
 * webhook uses this so a retried delivery cannot run the post-payment work twice.
 */
const markOrderPaidIfPendingRepo = async (orderId, paymentId) => {
    return await workshopOrders_1.default.findOneAndUpdate({ _id: orderId, paymentStatus: { $ne: 'paid' } }, { paymentStatus: 'paid', paymentId }, { new: true });
};
exports.markOrderPaidIfPendingRepo = markOrderPaidIfPendingRepo;
const orderExistsRepo = async (orderId) => {
    return !!(await workshopOrders_1.default.exists({ _id: orderId }));
};
exports.orderExistsRepo = orderExistsRepo;
/**
 * The booking types inside an order (and when the order was made), used to decide
 * which app confirms it. Null when the order does not exist. Read-only: it never
 * changes the order.
 */
const getOrderBookingTypesRepo = async (orderId) => {
    const order = await workshopOrders_1.default.findOne({ _id: orderId })
        .select('items.bookingId createdAt')
        .lean();
    if (!order)
        return null;
    const bookingIds = (order.items || []).map((item) => item.bookingId).filter(Boolean);
    const bookings = bookingIds.length
        ? await workshopBookingModel_1.default.find({ _id: { $in: bookingIds } }).select('bookingType').lean()
        : [];
    return {
        bookingTypes: bookings.map((booking) => booking.bookingType).filter(Boolean),
        createdAt: order.createdAt,
    };
};
exports.getOrderBookingTypesRepo = getOrderBookingTypesRepo;
/**
 * Pending orders that have a Stripe payment page and might have been paid: the
 * ones the payment check asks Stripe about. Orders whose page is known to be
 * expired are left out, and so is anything older than `since`.
 */
const findOrdersAwaitingPaymentCheckRepo = async ({ since, limit = 100 }) => {
    return await workshopOrders_1.default.find({
        paymentStatus: 'pending',
        isDeleted: false,
        stripeSessionId: { $exists: true, $nin: [null, ''] },
        stripeSessionStatus: { $ne: 'expired' },
        createdAt: { $gte: since },
    })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('_id orderNumber stripeSessionId grandTotal currency paymentStatus createdAt')
        .lean();
};
exports.findOrdersAwaitingPaymentCheckRepo = findOrdersAwaitingPaymentCheckRepo;
const findOrderForPaymentCheckRepo = async (orderId) => {
    return await workshopOrders_1.default.findOne({ _id: orderId, isDeleted: false })
        .select('_id orderNumber stripeSessionId stripeSessionStatus grandTotal currency paymentStatus paymentCheckedAt createdAt')
        .lean();
};
exports.findOrderForPaymentCheckRepo = findOrderForPaymentCheckRepo;
/** Records that Stripe was asked, and what it said about the payment page. */
const markOrderPaymentCheckedRepo = async (orderId, sessionStatus) => {
    return await workshopOrders_1.default.updateOne({ _id: orderId }, {
        $set: {
            paymentCheckedAt: new Date(),
            ...(sessionStatus ? { stripeSessionStatus: sessionStatus } : {}),
        },
    });
};
exports.markOrderPaymentCheckedRepo = markOrderPaymentCheckedRepo;
/** Puts an order back to pending so Stripe's retry can process it again. */
const revertOrderToPendingRepo = async (orderId) => {
    return await workshopOrders_1.default.updateOne({ _id: orderId }, { paymentStatus: 'pending' });
};
exports.revertOrderToPendingRepo = revertOrderToPendingRepo;
const findOrderByCheckoutKeyRepo = async (checkoutKey) => {
    return await workshopOrders_1.default.findOne({ checkoutKey, isDeleted: false });
};
exports.findOrderByCheckoutKeyRepo = findOrderByCheckoutKeyRepo;
/** Frees a checkout key whose order can no longer be paid, so the key can be used again. */
const releaseCheckoutKeyRepo = async (orderId) => {
    return await workshopOrders_1.default.updateOne({ _id: orderId }, { $unset: { checkoutKey: 1 } });
};
exports.releaseCheckoutKeyRepo = releaseCheckoutKeyRepo;
const saveOrderStripeSessionRepo = async (orderId, session) => {
    return await workshopOrders_1.default.updateOne({ _id: orderId }, {
        stripeSessionId: session.id,
        stripeSessionUrl: session.url,
        holdExpiresAt: session.holdExpiresAt,
    });
};
exports.saveOrderStripeSessionRepo = saveOrderStripeSessionRepo;
/** A retry of the same cart may carry updated contact details; keep the bookings in step. */
const updateBookingsCustomerRepo = async (bookingIds, customer) => {
    return await workshopBookingModel_1.default.updateMany({ _id: { $in: bookingIds }, paymentStatus: 'pending' }, { customer });
};
exports.updateBookingsCustomerRepo = updateBookingsCustomerRepo;
/**
 * Throws away a checkout that never reached a payable Stripe session: the
 * bookings and the order are soft-deleted (so they stop showing in the dashboard)
 * and their seat holds end immediately. Never touches anything already paid.
 */
const discardPendingCheckoutRepo = async ({ bookingIds = [], orderId }) => {
    if (bookingIds.length) {
        await workshopBookingModel_1.default.updateMany({ _id: { $in: bookingIds }, paymentStatus: { $ne: 'paid' } }, { isDeleted: true, holdExpiresAt: new Date(0) });
    }
    if (orderId) {
        await workshopOrders_1.default.updateOne({ _id: orderId, paymentStatus: { $ne: 'paid' } }, { isDeleted: true, holdExpiresAt: new Date(0), $unset: { checkoutKey: 1 } });
    }
};
exports.discardPendingCheckoutRepo = discardPendingCheckoutRepo;
const getOrderByIdRepo = async (orderId) => {
    return await workshopOrders_1.default.findOne({ _id: orderId, isDeleted: false }).populate({
        path: 'items.bookingId',
        populate: {
            path: 'workshopId',
            select: 'title bannerImage images',
        },
    });
};
exports.getOrderByIdRepo = getOrderByIdRepo;
const updateBookingsPaymentStatusByIds = async (bookingIds, paymentStatus) => {
    return await workshopBookingModel_1.default.updateMany({ _id: { $in: bookingIds } }, {
        paymentStatus: paymentStatus,
        bookingStatus: paymentStatus === 'paid' ? 'confirmed' : 'pending',
    });
};
exports.updateBookingsPaymentStatusByIds = updateBookingsPaymentStatusByIds;
/**
 * Stamps each booking with the times of the slot it was booked into. One
 * bulkWrite instead of an update per booking, since a single order can contain
 * bookings sitting in different slots.
 */
const updateBookingsSlotTimesByIds = async (updates) => {
    if (!updates?.length) {
        return null;
    }
    return await workshopBookingModel_1.default.bulkWrite(updates.map((update) => ({
        updateOne: {
            filter: { _id: update.bookingId },
            update: {
                $set: { startTime: update.startTime, endTime: update.endTime },
            },
        },
    })));
};
exports.updateBookingsSlotTimesByIds = updateBookingsSlotTimesByIds;
/**
 * Mirrors the slot times onto the matching order items, so the order document
 * alone is enough to render a schedule without re-resolving slots.
 */
const updateOrderItemsSlotTimes = async (orderId, updates) => {
    if (!updates?.length) {
        return null;
    }
    return await workshopOrders_1.default.bulkWrite(updates.map((update) => ({
        updateOne: {
            filter: { _id: orderId },
            update: {
                $set: {
                    'items.$[item].startTime': update.startTime,
                    'items.$[item].endTime': update.endTime,
                },
            },
            arrayFilters: [{ 'item.bookingId': new mongoose_1.default.Types.ObjectId(update.bookingId) }],
        },
    })));
};
exports.updateOrderItemsSlotTimes = updateOrderItemsSlotTimes;
const GIFT_LIST_BOOKING_TYPES = ['gift'];
const GIFT_LIST_STATUSES = ['pending', 'completed', 'redeemed'];
const getAllWorkshopBookings = async (filters, limit, page) => {
    const query = { isDeleted: false };
    const searchClause = (0, bookingSearch_1.buildBookingSearchClause)(filters.search);
    if (searchClause) {
        query.$and = searchClause.$and;
    }
    if (filters.bookingStatus && filters.bookingStatus !== 'All') {
        query.bookingStatus = filters.bookingStatus;
    }
    /* Item tracking stage — 'none' means the journey has not been started, which
     * covers both Air-Dry bookings and fired ones whose workshop is still to run. */
    if (filters.trackingStatus && filters.trackingStatus !== 'All') {
        query['tracking.status'] =
            filters.trackingStatus === 'none' ? { $exists: false } : filters.trackingStatus;
    }
    /* Payment Status */
    if (filters.paymentStatus && filters.paymentStatus !== 'All') {
        query.paymentStatus = filters.paymentStatus;
    }
    /* Gift vouchers. Only known words are used, and only as plain strings, so a
     * crafted query can never reach the database as an operator. */
    if (typeof filters.bookingType === 'string' && GIFT_LIST_BOOKING_TYPES.includes(filters.bookingType)) {
        query.bookingType = filters.bookingType;
    }
    if (typeof filters.giftStatus === 'string' && GIFT_LIST_STATUSES.includes(filters.giftStatus)) {
        query.giftStatus = filters.giftStatus;
    }
    /* Date Range Filter */
    if (filters.startDate && filters.endDate) {
        query.bookingDate = {
            $gte: filters.startDate,
            $lte: filters.endDate,
        };
    }
    const skip = (page - 1) * limit;
    const data = await workshopBookingModel_1.default
        .find(query)
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(skip)
        .lean();
    const totalCount = await workshopBookingModel_1.default.countDocuments(query);
    return {
        data,
        totalCount,
    };
};
exports.getAllWorkshopBookings = getAllWorkshopBookings;
const fetchWorkshopBookingById = async (id) => {
    const booking = await workshopBookingModel_1.default
        .findOne({
        _id: new mongoose_1.default.Types.ObjectId(id),
        isDeleted: false,
    })
        .populate({
        path: 'workshopId',
        select: 'title defaultSlots',
    })
        .select({
        workshopId: 1,
        bookingDate: 1,
        bookingNumber: 1,
        items: 1,
        totalPeople: 1,
        totalAmount: 1,
        currency: 1,
        taxPercent: 1,
        taxAmount: 1,
        grandTotal: 1,
        bookingStatus: 1,
        paymentStatus: 1,
        bookingType: 1,
        makingType: 1,
        giftStatus: 1,
        giftDetails: 1,
        giftValidity: 1,
        customer: 1,
        slotId: 1,
        tracking: 1,
        createdAt: 1,
    })
        .lean();
    if (!booking)
        return null;
    const workshop = booking.workshopId;
    // 🔹 Find slot details
    let slotStartTime = '';
    let slotEndTime = '';
    if (workshop?.defaultSlots && booking.slotId) {
        const slot = workshop.defaultSlots.find((s) => s._id.toString() === booking.slotId.toString());
        slotStartTime = slot?.startTime || '';
        slotEndTime = slot?.endTime || '';
    }
    // 🔹 Optimized response
    const response = {
        _id: booking._id,
        bookingNumber: booking.bookingNumber,
        bookingDate: booking.bookingDate,
        workshopTitle: workshop?.title || '',
        slotStartTime,
        slotEndTime,
        items: booking.items,
        totalPeople: booking.totalPeople,
        totalAmount: booking.totalAmount,
        currency: booking.currency,
        taxPercent: booking.taxPercent,
        taxAmount: booking.taxAmount,
        grandTotal: booking.grandTotal,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        bookingType: booking.bookingType,
        makingType: booking.makingType,
        giftStatus: booking.giftStatus,
        giftDetails: booking.giftDetails,
        giftValidity: booking.giftValidity,
        customer: booking.customer,
        tracking: booking.tracking,
        createdAt: booking.createdAt,
    };
    return response;
};
exports.fetchWorkshopBookingById = fetchWorkshopBookingById;
const createCartRepo = async (data) => {
    const cart = new cartModel_1.default(data);
    return await cart.save();
};
exports.createCartRepo = createCartRepo;
const getCartByUserIdRepo = async (userId) => {
    return await cartModel_1.default
        .findOne({
        userId: new mongoose_1.default.Types.ObjectId(userId),
    })
        .populate({
        path: 'items.workshopId',
        select: 'title bannerImage images options defaultSlots',
    });
};
exports.getCartByUserIdRepo = getCartByUserIdRepo;
/**
 * Drops the given item positions from a user's cart and recalculates totals.
 *
 * The document is reloaded here without populate so saving it writes plain
 * workshop references back; the indexes come from the populated read in the
 * use case and address the same positions in the same array.
 */
const removeCartItemsByIndexRepo = async (userId, indexes) => {
    if (!indexes.length)
        return null;
    const cart = await cartModel_1.default.findOne({
        userId: new mongoose_1.default.Types.ObjectId(userId),
    });
    if (!cart)
        return null;
    const dropped = new Set(indexes);
    cart.items = cart.items.filter((_, index) => !dropped.has(index));
    cart.totalPeople = cart.items.reduce((sum, i) => sum + i.people, 0);
    cart.totalAmount = cart.items.reduce((sum, i) => sum + i.subtotal, 0);
    cart.taxPercent = 5;
    cart.taxAmount = (cart.totalAmount * cart.taxPercent) / 100;
    cart.grandTotal = cart.totalAmount + cart.taxAmount;
    return await cart.save();
};
exports.removeCartItemsByIndexRepo = removeCartItemsByIndexRepo;
const clearCartRepo = async (userId) => {
    return await cartModel_1.default.findOneAndUpdate({ userId: new mongoose_1.default.Types.ObjectId(userId) }, {
        items: [],
        totalPeople: 0,
        totalAmount: 0,
        taxAmount: 0,
        grandTotal: 0,
    });
};
exports.clearCartRepo = clearCartRepo;
// Bookingwith session
// export const fetchWorkshopBookingById = async (id: string) => {
//   const dbQuery = {
//     _id: new mongoose.Types.ObjectId(id),
//     isDeleted: false,
//   };
//   return await workshopBookingModel
//     .findOne(dbQuery)
//     .populate({
//       path: 'workshopId',
//       select: 'title slug duration',
//     })
//     .populate({
//       path: 'slotId',
//       select: 'startTime endTime',
//     })
//     .populate({
//       path: 'items.optionId',
//       select: 'title',
//     })
//     .populate({
//       path: 'userId',
//       select: 'firstName lastName email',
//     })
//     .select({
//       isDeleted: 0,
//       updatedAt: 0,
//       __v: 0,
//     })
//     .lean();
// };
const getBookingsByIdsRepo = async (bookingIds) => {
    if (!bookingIds?.length) {
        return [];
    }
    return await workshopBookingModel_1.default.find({
        _id: { $in: bookingIds },
    });
};
exports.getBookingsByIdsRepo = getBookingsByIdsRepo;
const getGiftBookingByIdRepo = async (bookingId) => {
    return workshopBookingModel_1.default.findOne({
        _id: bookingId,
        bookingType: 'gift',
        isDeleted: false,
    });
};
exports.getGiftBookingByIdRepo = getGiftBookingByIdRepo;
const getBookingByVoucherCodeRepo = async (bookingId, voucherCode) => {
    return workshopBookingModel_1.default.findOne({
        _id: bookingId,
        'giftDetails.voucherCode': voucherCode,
        bookingType: 'gift',
        isDeleted: false,
    });
};
exports.getBookingByVoucherCodeRepo = getBookingByVoucherCodeRepo;
const redeemGiftBookingRepo = async (bookingId, bookingDate, slotId) => {
    return workshopBookingModel_1.default.findByIdAndUpdate(bookingId, {
        $set: {
            bookingDate,
            slotId,
            giftStatus: 'redeemed',
            bookingStatus: 'confirmed',
        },
    }, { new: true });
};
exports.redeemGiftBookingRepo = redeemGiftBookingRepo;
/**
 * Marks a gift voucher redeemed, once. The update only matches a paid voucher
 * that is not redeemed yet, so of two simultaneous redemptions exactly one gets
 * the document back and the other gets null.
 */
const claimGiftVoucherRepo = async (bookingId, voucherCode) => {
    return workshopBookingModel_1.default.findOneAndUpdate({
        _id: bookingId,
        'giftDetails.voucherCode': voucherCode,
        bookingType: 'gift',
        isDeleted: false,
        paymentStatus: 'paid',
        giftStatus: { $ne: 'redeemed' },
    }, { $set: { giftStatus: 'redeemed', redeemedAt: new Date() } }, { new: true });
};
exports.claimGiftVoucherRepo = claimGiftVoucherRepo;
/** Undoes a claim when the session could not be booked, so the voucher can be used again. */
const releaseGiftVoucherClaimRepo = async (bookingId) => {
    return workshopBookingModel_1.default.updateOne({ _id: bookingId }, { $set: { giftStatus: 'completed' }, $unset: { redeemedAt: 1, redeemedBookingId: 1 } });
};
exports.releaseGiftVoucherClaimRepo = releaseGiftVoucherClaimRepo;
/** Links the purchase booking to the session booking made from it. */
const linkRedeemedGiftBookingRepo = async (purchaseBookingId, sessionBookingId) => {
    return workshopBookingModel_1.default.updateOne({ _id: purchaseBookingId }, { $set: { redeemedBookingId: sessionBookingId } });
};
exports.linkRedeemedGiftBookingRepo = linkRedeemedGiftBookingRepo;
/** Removes a session booking that was written but could not be kept. */
const discardGiftSessionBookingRepo = async (sessionBookingId) => {
    return workshopBookingModel_1.default.updateOne({ _id: sessionBookingId }, { $set: { isDeleted: true } });
};
exports.discardGiftSessionBookingRepo = discardGiftSessionBookingRepo;
const fetchPotteryWorkshopCapacity = async (data) => {
    const { bookingDate, startTime, endTime } = data;
    // A window the studio closed has no seats at all, whatever is booked in it.
    if (await (0, blockedTimeRepo_1.findBlockForSlot)(bookingDate, { startTime, endTime })) {
        return {
            bookingDate,
            startTime,
            endTime,
            isBlocked: true,
            reason: blockedTimes_1.SLOT_BLOCKED_REASON,
            totalCapacity: (0, slotCapacity_1.isEventsBooking)(data.bookingType)
                ? slotCapacity_1.EXCLUSIVE_EVENT_SLOT_CAPACITY
                : slotCapacity_1.STANDARD_SLOT_CAPACITY,
            bookedCount: 0,
            remainingCapacity: 0,
        };
    }
    // The number the page shows under a time slot, by the studio rules: a free
    // event slot is 25; a regular workshop is 12 minus the guests already booked
    // in any regular workshop at that time; anything an event, the lunch break or
    // a full room has taken is 0.
    const studio = await evaluateStudioSlot({
        bookingDate,
        slot: { startTime, endTime },
        bookingType: data.bookingType,
        guests: 0,
    });
    return {
        bookingDate,
        startTime,
        endTime,
        isBlocked: false,
        reason: studio.reason,
        totalCapacity: studio.capacity,
        bookedCount: studio.booked,
        remainingCapacity: studio.remaining,
    };
};
exports.fetchPotteryWorkshopCapacity = fetchPotteryWorkshopCapacity;
const buildDeletableBookingsQuery = (filters) => {
    const query = {
        isDeleted: false,
        // `collected` joins `confirmed` on the protected list: it is the end of a
        // real booking, not an abandoned one.
        bookingStatus: { $nin: ['confirmed', 'collected'] },
        // A completed booking whose pieces are still in the kiln is live work with
        // a tracking link already in the customer's inbox, so it is off limits too.
        'tracking.status': { $exists: false },
    };
    if (filters.ids && filters.ids.length) {
        query._id = { $in: filters.ids.map((id) => new mongoose_1.default.Types.ObjectId(id)) };
        // An explicit selection is already precise — the list filters that were
        // active when the rows were picked must not narrow it any further.
        return query;
    }
    const searchClause = (0, bookingSearch_1.buildBookingSearchClause)(filters.search);
    if (searchClause) {
        query.$and = searchClause.$and;
    }
    if (filters.bookingStatus && filters.bookingStatus !== 'All') {
        query.bookingStatus = filters.bookingStatus;
    }
    if (filters.paymentStatus && filters.paymentStatus !== 'All') {
        query.paymentStatus = filters.paymentStatus;
    }
    if (filters.startDate && filters.endDate) {
        query.bookingDate = {
            $gte: filters.startDate,
            $lte: filters.endDate,
        };
    }
    return query;
};
exports.buildDeletableBookingsQuery = buildDeletableBookingsQuery;
const countDeletableBookings = async (filters) => {
    return await workshopBookingModel_1.default.countDocuments((0, exports.buildDeletableBookingsQuery)(filters));
};
exports.countDeletableBookings = countDeletableBookings;
/**
 * An order stays visible until every booking it points at is gone, so an order
 * that mixes a failed booking with a confirmed one is left alone.
 */
const softDeleteEmptiedOrders = async (deletedBookingIds) => {
    const affectedOrders = await workshopOrders_1.default
        .find({ isDeleted: false, 'items.bookingId': { $in: deletedBookingIds } })
        .select('_id items.bookingId')
        .lean();
    if (!affectedOrders.length)
        return 0;
    const referencedIds = affectedOrders.flatMap((order) => order.items.map((item) => item.bookingId));
    const stillLive = await workshopBookingModel_1.default
        .find({ _id: { $in: referencedIds }, isDeleted: false })
        .select('_id')
        .lean();
    const liveIds = new Set(stillLive.map((booking) => booking._id.toString()));
    const emptiedOrderIds = affectedOrders
        .filter((order) => !order.items.some((item) => liveIds.has(item.bookingId.toString())))
        .map((order) => order._id);
    if (!emptiedOrderIds.length)
        return 0;
    const result = await workshopOrders_1.default.updateMany({ _id: { $in: emptiedOrderIds } }, { $set: { isDeleted: true } });
    return result.modifiedCount;
};
/**
 * Soft delete — the rows keep existing in Mongo with isDeleted: true, which is
 * what every booking read query already filters on, so they simply disappear
 * from the dashboard and can be restored by flipping the flag back.
 */
const softDeleteBookings = async (filters) => {
    const query = (0, exports.buildDeletableBookingsQuery)(filters);
    const targets = await workshopBookingModel_1.default.find(query).select('_id').lean();
    if (!targets.length)
        return { deletedCount: 0, deletedOrderCount: 0 };
    const targetIds = targets.map((booking) => booking._id);
    const result = await workshopBookingModel_1.default.updateMany({ _id: { $in: targetIds } }, { $set: { isDeleted: true } });
    const deletedOrderCount = await softDeleteEmptiedOrders(targetIds);
    return { deletedCount: result.modifiedCount, deletedOrderCount };
};
exports.softDeleteBookings = softDeleteBookings;
/* ---------------- ITEM TRACKING ---------------- */
/**
 * The booking behind an admin tracking action, as a live document rather than
 * a lean object — the use case mutates nested tracking fields and saves.
 */
const getBookingForTrackingRepo = async (id) => {
    return await workshopBookingModel_1.default.findOne({
        _id: new mongoose_1.default.Types.ObjectId(id),
        isDeleted: false,
    });
};
exports.getBookingForTrackingRepo = getBookingForTrackingRepo;
/**
 * The booking behind a tracking link. The token is the only credential the
 * customer has, so the lookup is by token alone and everything the public page
 * does not need stays unselected.
 */
const getBookingByTrackingTokenRepo = async (token) => {
    return await workshopBookingModel_1.default
        .findOne({ 'tracking.token': token, isDeleted: false })
        .populate({ path: 'workshopId', select: 'title image bannerImage' })
        .select({
        bookingNumber: 1,
        bookingDate: 1,
        startTime: 1,
        endTime: 1,
        workshopId: 1,
        items: 1,
        totalPeople: 1,
        makingType: 1,
        currency: 1,
        totalAmount: 1,
        taxAmount: 1,
        grandTotal: 1,
        'customer.firstName': 1,
        'customer.lastName': 1,
        'customer.email': 1,
        'customer.phone': 1,
        tracking: 1,
        createdAt: 1,
    })
        .lean();
};
exports.getBookingByTrackingTokenRepo = getBookingByTrackingTokenRepo;
/**
 * Every tracked piece the scheduler still has work to do on.
 *
 * `ready` is included because a ready piece still has a warning email and a
 * discard date ahead of it; only collected and discarded pieces are finished.
 */
const findActiveTrackedBookingsRepo = async () => {
    return await workshopBookingModel_1.default
        .find({
        isDeleted: false,
        'tracking.status': { $in: ['created', 'drying', 'firing', 'painting', 'delay', 'ready'] },
    })
        .sort({ 'tracking.startedAt': 1 });
};
exports.findActiveTrackedBookingsRepo = findActiveTrackedBookingsRepo;
/** Bookings whose pieces are still in the studio, for the dashboard summary. */
const countTrackedBookingsByStatusRepo = async () => {
    const rows = await workshopBookingModel_1.default.aggregate([
        { $match: { isDeleted: false, 'tracking.status': { $exists: true } } },
        { $group: { _id: '$tracking.status', count: { $sum: 1 } } },
    ]);
    return rows.reduce((counts, row) => ({ ...counts, [row._id]: row.count }), {});
};
exports.countTrackedBookingsByStatusRepo = countTrackedBookingsByStatusRepo;
/** True when the token is already taken — collisions are vanishingly rare but free to rule out. */
const trackingTokenExistsRepo = async (token) => {
    return !!(await workshopBookingModel_1.default.exists({ 'tracking.token': token }));
};
exports.trackingTokenExistsRepo = trackingTokenExistsRepo;
/* ---------------- moving a paid booking to another date or slot ---------------- */
/** The booking as stored, for the reschedule checks. */
const getBookingForRescheduleRepo = async (id) => {
    return await workshopBookingModel_1.default.findOne({ _id: id, isDeleted: false }).lean();
};
exports.getBookingForRescheduleRepo = getBookingForRescheduleRepo;
/**
 * Moves one booking to a new date and slot, in one step that only matches while
 * the booking is still exactly where the admin saw it. A double click, or two
 * admins at once, therefore moves it once: the second request matches nothing
 * and gets null. The move is written to the booking's history in the same step.
 */
const moveBookingRepo = async (booking, target, entry) => {
    return await workshopBookingModel_1.default.findOneAndUpdate({
        _id: booking._id,
        isDeleted: false,
        paymentStatus: 'paid',
        bookingDate: booking.bookingDate,
        slotId: booking.slotId,
        'tracking.status': { $exists: false },
    }, {
        $set: {
            bookingDate: target.bookingDate,
            slotId: target.slotId,
            startTime: target.startTime,
            endTime: target.endTime,
        },
        $push: { rescheduleHistory: entry },
    }, { new: true }).lean();
};
exports.moveBookingRepo = moveBookingRepo;
/** Puts a booking back where it was when the move could not be kept. */
const undoMoveBookingRepo = async (moved, original) => {
    return await workshopBookingModel_1.default.findOneAndUpdate({ _id: moved._id, bookingDate: moved.bookingDate, slotId: moved.slotId }, {
        $set: {
            bookingDate: original.bookingDate,
            slotId: original.slotId,
            startTime: original.startTime,
            endTime: original.endTime,
        },
        $pop: { rescheduleHistory: 1 },
    }, { new: true }).lean();
};
exports.undoMoveBookingRepo = undoMoveBookingRepo;
/** Mirrors the new date and slot onto the order's item, as the payment flow does. */
const updateOrderItemSlotRepo = async (bookingId, target) => {
    return await workshopOrders_1.default.updateMany({ 'items.bookingId': bookingId }, {
        $set: {
            'items.$[item].bookingDate': target.bookingDate,
            'items.$[item].slotId': target.slotId,
            'items.$[item].startTime': target.startTime,
            'items.$[item].endTime': target.endTime,
        },
    }, { arrayFilters: [{ 'item.bookingId': bookingId }] });
};
exports.updateOrderItemSlotRepo = updateOrderItemSlotRepo;
