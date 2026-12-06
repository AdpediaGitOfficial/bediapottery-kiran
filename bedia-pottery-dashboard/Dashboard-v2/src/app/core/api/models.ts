// Response shapes the dashboard reads. Taken from the legacy source and the live-data schema (mongodump).
// All list/detail responses are wrapped as { success, message?, result }.

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  result: T;
}

export interface DashboardStats {
  totalUsers: number;
  newUsersThisMonth: number;
  currentMonthRevenue: number;
  growthPercentage: number;
  totalBookings: number;
  totalOrders: number;
}

export interface DailyCount {
  date: string;
  count: number;
}

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'collected';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type TrackingStatus = 'created' | 'drying' | 'firing' | 'painting' | 'delay' | 'ready' | 'collected' | 'discarded';
export type BookingType = 'normal' | 'pottery' | 'gift' | 'events';

export interface BookingItem {
  optionId?: string;
  optionTitle?: string;
  price?: number;
  people?: number;
  adult?: number;
  child?: number;
  subtotal?: number;
}

export interface Booking {
  _id: string;
  /** The workshop booked: a bare id, or populated as `{_id, title}`. */
  workshopId?: string | { _id: string; title?: string } | null;
  bookingNumber: string;
  bookingType?: BookingType;
  bookingStatus: BookingStatus;
  paymentStatus: PaymentStatus;
  giftStatus?: 'pending' | 'completed' | 'redeemed';
  bookingDate?: string;
  startTime?: string;
  endTime?: string;
  createdAt?: string;
  makingType?: string;
  currency?: string;
  totalPeople?: number;
  totalAmount?: number;
  taxAmount?: number;
  grandTotal?: number;
  customer?: { firstName?: string; lastName?: string; email?: string; phone?: string };
  items?: BookingItem[];
  tracking?: { status?: TrackingStatus; itemCodes?: string[]; isDelayed?: boolean; clayCategory?: 'terracotta' | 'ceramic' | null };
}

export interface HistoryEntry {
  status: TrackingStatus;
  at: string;
  by?: string;
  note?: string;
}

/** Server-computed tracking block returned by GET /workshop/workshop-booking/:id as `trackingSummary`. */
export interface TrackingSummary {
  isTracked: boolean;
  clayCategory?: 'terracotta' | 'ceramic' | null;
  clayLabel?: string;
  status?: TrackingStatus;
  itemCodes?: string[];
  isDelayed?: boolean;
  delayNote?: string;
  trackingUrl?: string;
  startedAt?: string;
  dryingAt?: string;
  firingAt?: string;
  paintingAt?: string;
  readyAt?: string;
  collectedAt?: string;
  discardedAt?: string;
  estimatedReadyFrom?: string;
  estimatedReadyTo?: string;
  estimatedCollectionDate?: string;
  collectionDeadline?: string;
  paintingWindowEnd?: string;
  history?: HistoryEntry[];
  emails?: Record<string, string | undefined>;
}

export interface BookingDetail extends Booking {
  workshopTitle?: string;
  slotStartTime?: string;
  slotEndTime?: string;
  taxPercent?: number;
  giftValidity?: string;
  customer?: Booking['customer'] & { address?: string; city?: string; country?: string; notes?: string };
  giftDetails?: {
    recipientName?: string;
    giftFor?: string;
    giftEmail?: string;
    giftPhone?: string;
    occasion?: string;
    personalMessage?: string;
    voucherCode?: string;
    sentAt?: string;
  };
  trackingSummary?: TrackingSummary;
}

export interface Paged<T> {
  data: T[];
  totalCount: number;
}

/** Filters accepted by GET /workshop/bookings/all (appended to page & limit). */
export interface BookingFilters {
  search?: string;
  bookingStatus?: string;
  paymentStatus?: string;
  trackingStatus?: string;
  startDate?: string;
  endDate?: string;
}

// ---- Workshops (shapes from the legacy form payload and the live schema) ----

export interface Category {
  _id: string;
  title: string;
  slug?: string;
  showOnHomepage?: boolean;
  isActive?: boolean;
}

export interface ClayType {
  _id: string;
  title: string;
}

export interface WorkshopSlot {
  _id?: string;
  label: string;
  /** Stored as "9:30 AM". */
  startTime: string;
  endTime: string;
  capacity?: number;
}

export interface WorkshopOption {
  _id?: string;
  clayTypeId?: string | null;
  title: string;
  price: number;
  currency: string;
  priceDescription?: string;
  description?: string;
  inclusions?: string[];
  image?: string;
  /** Note the API's spelling: lower-case "t" in "thumbnail". */
  clayTypethumbnailImage?: string;
  clayTypeVideo?: string;
}

export interface Workshop {
  _id: string;
  title: string;
  slug?: string;
  /** adminAll returns the category populated; GET /workshop/:id may return either form. */
  categoryId: string | { _id: string; title: string } | null;
  shortDescription?: string;
  description?: string;
  overview?: string;
  bannerImage?: string;
  journeyImage?: string[];
  images?: { image: string; title?: string }[];
  options?: WorkshopOption[];
  defaultSlots?: WorkshopSlot[];
  includes?: { title: string }[];
  moreDetails?: { title: string; icon?: string; description?: string }[];
  nonAvailabilityDays?: string[];
  /** Calendar days, "YYYY-MM-DD" (older records may carry a full ISO string). */
  nonAvailabilityDates?: string[];
  isActive: boolean;
  showOnHomepage?: boolean;
}

/** Body of POST /workshop and PUT /workshop/:id, identical to the legacy form's. `showOnHomepage` is omitted unless the category allows it. */
export type WorkshopPayload = Omit<Workshop, '_id' | 'slug' | 'categoryId'> & { categoryId: string };

/** A window the studio is unavailable, as stored by the API (GET/POST /studio/blocked-times). */
export interface BlockedTime {
  _id?: string;
  /** YYYY-MM-DD (older records may carry a full ISO string). */
  date: string;
  /** "10:30 AM"; absent when `allSlots` is true. */
  startTime?: string;
  endTime?: string;
  allSlots?: boolean;
  reason: string;
}

/** Body of POST /studio/blocked-times: either all slots, or a time window. */
export type BlockedTimePayload = { date: string; reason: string } & ({ allSlots: true } | { startTime: string; endTime: string });

// ---- Content screens: categories, FAQs, terms & conditions, opening hours ----

export interface CategoryDoc {
  _id: string;
  title: string;
  slug?: string;
  description?: string;
  shortDescription?: string;
  /** Uploaded image URLs. */
  image?: string[];
  /** A bare id in list responses, populated as `{_id, title}` in GET /category/:id. */
  parentId?: string | { _id: string; title: string } | null;
  showOnHomepage?: boolean;
  isActive: boolean;
}
/** POST /category body (the legacy create form never sent `parentId`; parent is set on edit). */
export interface CategoryCreatePayload { title: string; description: string; shortDescription: string; isActive: boolean; image: string[]; showOnHomepage: boolean }
/** PUT /category/:id body. */
export type CategoryUpdatePayload = CategoryCreatePayload & { parentId: string | null };

export interface Faq { _id: string; question: string; answer: string; /** A category slug, or "general". */ category?: string; isActive: boolean }
export type FaqPayload = Pick<Faq, 'question' | 'answer' | 'isActive'> & { category: string };

export interface TermsDoc { _id: string; title: string; /** HTML. */ content: string; isActive: boolean }
export type TermsPayload = Pick<TermsDoc, 'title' | 'content' | 'isActive'>;

export interface OpeningHour { _id: string; title: string; /** "Monday - Friday" */ days: string; /** "09:30 AM" (zero-padded) */ openTime: string; closeTime: string; isActive: boolean }
export type OpeningHourPayload = Omit<OpeningHour, '_id'>;

// ---- Reviews ----

export interface GoogleReview {
  _id: string;
  authorName: string;
  rating: number;
  text?: string;
  /** Google-synced reviews store an absolute URL; manual ones a path served by our own API. */
  profilePhotoUrl?: string;
  /** Unix time in SECONDS. */
  reviewTime: number;
  isActive: boolean;
  source?: 'google' | 'manual';
}

/** One slot of the booking's workshop on the chosen date, with the website's verdict (GET .../reschedule-options). */
export interface RescheduleSlot {
  slotId: string;
  label: string;
  startTime: string;
  endTime: string;
  available: boolean;
  /** Why it cannot be chosen (shown to the admin); null when available. */
  reason: string | null;
  remaining: number;
}

export interface RescheduleBlock {
  id: string;
  allSlots: boolean;
  startTime: string | null;
  endTime: string | null;
  reason: string;
}

export interface RescheduleOptions {
  booking: {
    id: string;
    bookingNumber: string;
    bookingType: string;
    workshopTitle: string;
    guests: number;
    customerName: string;
    date: string;
    slot: { slotId: string; label: string; startTime: string; endTime: string } | null;
  };
  /** Blocked times on the booking's current date that overlap its slot: the admin may take them down too. */
  blocksOnCurrentDate: RescheduleBlock[];
  /** The date these slots are for; null until a date is chosen. */
  date: string | null;
  slots: RescheduleSlot[];
}

export interface ReschedulePayload {
  date: string;
  slotId: string;
  reason?: string;
  notifyCustomer: boolean;
  removeBlockIds: string[];
}

export interface RescheduleResult {
  bookingId: string;
  bookingNumber: string;
  from: { date: string; startTime: string; endTime: string };
  to: { date: string; startTime: string; endTime: string };
  emailSent: boolean;
  notifyCustomer: boolean;
  blocksRemoved: string[];
  blocksNotRemoved: { id: string; reason: string }[];
}
