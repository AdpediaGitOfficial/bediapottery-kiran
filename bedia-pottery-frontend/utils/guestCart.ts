
import { CartData, CartItem, getCartData } from '@/services/cart.service'
import { BookingService } from '@/services/booking.service'
import { useAuthStore } from '@/store/authStore'
import { BookingData } from '@/types'
import {
  GuestCartDisplayInfo,
  GuestCartItem,
  useGuestCartStore,
} from '@/store/guestCartStore'
import { DEFAULT_VAT_RATE } from '@/utils/cartTotals'
import { slotsOverlap } from '@/utils/slotTimes'
import {
  isEventLine,
  isMergeable,
  isRegularLine,
  notEnoughSeatsMessage,
  seatsHeldInCart,
  STANDARD_SLOT_CAPACITY,
} from '@/utils/cartSeats'

const inFlightBookingKeys = new Set<string>()

function normalizeDate(date?: string) {
  if (!date) return ''

  return date.split('T')[0].trim()
}

function normalizeTime(time?: string) {
  if (!time) return ''

  return time.trim()
}

function normalizeWorkshopId(workshopId: unknown): string {
  if (!workshopId) return ''

  if (typeof workshopId === 'string') {
    return workshopId
  }

  if (typeof workshopId === 'object') {
    const value = workshopId as {
      _id?: string
      id?: string
    }

    return value._id ?? value.id ?? ''
  }

  return String(workshopId)
}

/**
 * This is the ONLY key used to determine duplicates.
 *
 * Same:
 *   workshop
 *   date
 *   start time
 *   end time
 *
 * = duplicate
 */
type BookingKeyInput = {
  workshopId?: unknown
  bookingDate?: string
  startTime?: string
  endTime?: string
}

function getBookingKey(bookingData: BookingKeyInput) {
  const workshopId = normalizeWorkshopId(bookingData.workshopId)
  const date = normalizeDate(bookingData.bookingDate)
  const startTime = normalizeTime(bookingData.startTime)
  const endTime = normalizeTime(bookingData.endTime)

  return [
    workshopId,
    date,
    startTime,
    endTime,
  ].join('|')
}

function isSameBooking(
  item: CartItem,
  bookingData: Omit<BookingData, 'userId'>
) {
  if (item.bookingType === 'gift' || bookingData.bookingType === 'gift') {
    return false
  }

  if (
    normalizeWorkshopId(item.workshopId) !==
    normalizeWorkshopId(bookingData.workshopId) ||
    normalizeDate(item.bookingDate) !==
    normalizeDate(bookingData.bookingDate)
  ) {
    return false
  }

  const hasTimes =
    normalizeTime(item.startTime) &&
    normalizeTime(item.endTime) &&
    normalizeTime(bookingData.startTime) &&
    normalizeTime(bookingData.endTime)

  if (hasTimes) {
    return (
      normalizeTime(item.startTime) === normalizeTime(bookingData.startTime) &&
      normalizeTime(item.endTime) === normalizeTime(bookingData.endTime)
    )
  }

  return Boolean(item.slotId && bookingData.slotId) &&
    item.slotId === bookingData.slotId
}

export function guestCartToCartData(
  items: GuestCartItem[]
): CartData[] {
  if (items.length === 0) {
    return []
  }

  const cartItems: CartItem[] = items.map(item => ({
    workshopId: {
      _id: item.bookingData.workshopId,
      title: item.display.workshopTitle,
      bannerImage: item.display.bannerImage,
      images: item.display.image
        ? [
            {
              image: item.display.image,
              title: item.display.workshopTitle,
              _id: item.bookingData.workshopId,
            },
          ]
        : [],
    },

    bookingDate: item.bookingData.bookingDate || '',

    slotId: item.bookingData.slotId ?? '',

    startTime:
      item.bookingData.startTime ??
      item.display.startTime,

    endTime:
      item.bookingData.endTime ??
      item.display.endTime,

    bookingType: item.bookingData.bookingType,

    workshopType: item.bookingData.workshopType,

    optionId: item.bookingData.optionId,

    optionTitle: item.display.optionTitle,

    people: item.bookingData.people,
    adult: item.bookingData.adult,
    child: item.bookingData.child,

    price: item.display.price,

    subtotal: item.display.subtotal,

    currency: item.display.currency,

    wheelPottery:
      item.display.wheelPottery ??
      item.bookingData.wheelPottery,

    handBuild:
      item.display.handBuild ??
      item.bookingData.handBuild,

    giftDetails: item.bookingData.giftDetails,
  }))

  const totalAmount = cartItems.reduce(
    (sum, cartItem) => sum + cartItem.subtotal,
    0
  )

  const totalPeople = cartItems.reduce(
    (sum, cartItem) => sum + cartItem.people,
    0
  )

  return [
    {
      _id: 'guest',
      userId: 'guest',
      items: cartItems,
      totalPeople,
      totalAmount,
      taxPercent: DEFAULT_VAT_RATE * 100,
      taxAmount: totalAmount * DEFAULT_VAT_RATE,
      grandTotal: totalAmount + totalAmount * DEFAULT_VAT_RATE,
      __v: 0,
    },
  ]
}

interface TimedCartLine {
  workshopId?: unknown
  bookingDate?: string
  slotId?: unknown
  startTime?: string
  endTime?: string
  bookingType?: string
  workshopType?: string
  people?: number
}

/** What adding to the cart did: a new line, or more guests on a line already there. */
export interface AddToCartResult {
  merged: boolean
  /** Guests on the line after this add. */
  totalPeople: number
}

/**
 * The studio is one room. Regular workshops (Kids, Adults, Family) may share a time
 * and the room's 12 seats, so two of them at overlapping times are fine here (the seat
 * total is checked separately). An EVENT needs the time to itself, so a cart cannot
 * hold an event and any other session at overlapping times on the same day: the
 * checkout would refuse it. Lines for the same session (same workshop and slot)
 * belong together, and gifts have no time.
 * Returns the line the new one clashes with, if any.
 */
function findOverlappingSession<T extends TimedCartLine>(
  existing: T[],
  candidate: TimedCartLine
): T | undefined {
  if (candidate.bookingType === 'gift' || !candidate.bookingDate) return undefined

  const candidateWorkshop = normalizeWorkshopId(candidate.workshopId)
  const candidateSlot = String(candidate.slotId ?? '')

  return existing.find(line => {
    if (line.bookingType === 'gift' || !line.bookingDate) return false
    if (normalizeDate(line.bookingDate) !== normalizeDate(candidate.bookingDate)) return false

    const sameSession =
      normalizeWorkshopId(line.workshopId) === candidateWorkshop &&
      String(line.slotId ?? '') === candidateSlot
    if (sameSession) return false

    // Two regular workshops share the room; only an event excludes everything else.
    if (!isEventLine(line) && !isEventLine(candidate)) return false

    return slotsOverlap(line, candidate)
  })
}

/**
 * Regular workshops at overlapping times share 12 seats, so what the cart already
 * holds there counts against the new line. Returns the message to show when the new
 * line does not fit, or null when it does.
 */
function findSeatShortage(
  existing: TimedCartLine[],
  candidate: TimedCartLine
): string | null {
  if (!isRegularLine(candidate)) return null

  const held = seatsHeldInCart(existing, candidate)
  const left = Math.max(0, STANDARD_SLOT_CAPACITY - held)

  return Number(candidate.people) > left
    ? notEnoughSeatsMessage(left, held)
    : null
}

/**
 * The lines in the customer's cart that have a date and time: the server cart when
 * they are signed in, the browser cart otherwise. Used to count the seats the cart
 * already holds, so a page can show how many are really left.
 */
export async function getCartLinesForSeats(): Promise<TimedCartLine[]> {
  const { user } = useAuthStore.getState()

  if (!user?.token || !user?.userId) {
    return useGuestCartStore.getState().items.map(item => item.bookingData)
  }

  const cart = await getCartData()
  return cart.flatMap(cartData => cartData.items ?? [])
}

function overlapMessage(line: TimedCartLine): string {
  const when = line.startTime && line.endTime ? ` (${line.startTime} - ${line.endTime})` : ''
  return (
    `You already have a session in your cart at an overlapping time on this date${when}. ` +
    'Only one booking can hold a time slot, so please choose another time.'
  )
}

export async function addToCartOrGuest(
  bookingData: Omit<BookingData, 'userId'>,
  display: GuestCartDisplayInfo,
  bookingService = new BookingService()
): Promise<AddToCartResult> {
  const { user } = useAuthStore.getState()

  const bookingKey = getBookingKey(bookingData)

  /**
   * ============================
   * GUEST USER
   * ============================
   */
  if (!user?.token || !user?.userId) {
    const clash = findOverlappingSession(
      useGuestCartStore.getState().items.map(item => item.bookingData),
      bookingData
    )
    if (clash) {
      throw new Error(overlapMessage(clash))
    }

    const shortage = findSeatShortage(
      useGuestCartStore.getState().items.map(item => item.bookingData),
      bookingData
    )
    if (shortage) {
      throw new Error(shortage)
    }

    const added = useGuestCartStore
      .getState()
      .addOrMergeItem({
        bookingData,
        display,
      })

    if (added.status === 'duplicate') {
      throw new Error(
        'This workshop is already in your cart for the selected date and time.'
      )
    }

    return {
      merged: added.status === 'merged',
      totalPeople: added.totalPeople,
    }
  }

  /**
   * ============================
   * PREVENT DOUBLE CLICK
   * ============================
   */
  if (inFlightBookingKeys.has(bookingKey)) {
    throw new Error(
      'This workshop is already being added for the selected date and time.'
    )
  }

  inFlightBookingKeys.add(bookingKey)

  try {
    /**
     * ============================
     * GET SERVER CART
     * ============================
     */
    const cart = await getCartData()

    const existingItems = cart.flatMap(
      cartData => cartData.items ?? []
    )

    /**
     * ============================
     * CHECK DUPLICATE
     * ============================
     * The same session added again grows the line already there (the server
     * merges the same workshop, slot and clay). Only family and event lines,
     * which are never merged, refuse a repeat.
     */
    const sameSessionItems = existingItems.filter(existingItem =>
      isSameBooking(existingItem, bookingData)
    )

    if (sameSessionItems.length > 0 && !isMergeable(bookingData)) {
      throw new Error(
        'This workshop is already in your cart for the selected date and time.'
      )
    }

    const clash = findOverlappingSession(existingItems, bookingData)
    if (clash) {
      throw new Error(overlapMessage(clash))
    }

    const shortage = findSeatShortage(existingItems, bookingData)
    if (shortage) {
      throw new Error(shortage)
    }

    const mergedLine = sameSessionItems.find(
      existingItem =>
        String(existingItem.optionId) === String(bookingData.optionId)
    )

    /**
     * ============================
     * ADD TO SERVER
     * ============================
     */
    const {
      startTime,
      endTime,
      ...cleanedBookingData
    } = bookingData as Omit<BookingData, 'userId'> & {
      startTime?: unknown
      endTime?: unknown
    }

    await bookingService.addToCart({
      ...cleanedBookingData,
      userId: user.userId,
    } as BookingData)

    return {
      merged: Boolean(mergedLine),
      totalPeople: (mergedLine?.people ?? 0) + bookingData.people,
    }
  } finally {
    inFlightBookingKeys.delete(bookingKey)
  }
}

export async function syncGuestCartToServer(
  userId: string
): Promise<void> {
  const {
    items,
    clearCart,
  } = useGuestCartStore.getState()

  if (items.length === 0) {
    return
  }

  const bookingService = new BookingService()

  const existingCart = await getCartData()

  const existingItems = existingCart.flatMap(
    cartData => cartData.items ?? []
  )

  /**
   * Keep track of guest items that were already synced.
   */
  const syncedKeys = new Set<string>()

  for (const item of items) {
    const bookingKey = getBookingKey(
      item.bookingData
    )

    /**
     * Already synced from guest cart
     */
    if (
      item.bookingData.bookingType !== 'gift' &&
      syncedKeys.has(bookingKey)
    ) {
      continue
    }

    /**
     * Already exists on server
     */
    const alreadyExistsOnServer = existingItems.some(existingItem =>
      isSameBooking(existingItem, item.bookingData)
    )

    if (alreadyExistsOnServer) {
      continue
    }

    const {
      startTime,
      endTime,
      ...cleanedBookingData
    } = item.bookingData as Omit<BookingData, 'userId'> & {
      startTime?: unknown
      endTime?: unknown
    }

    await bookingService.addToCart({
      ...cleanedBookingData,
      userId,
    } as BookingData)

    syncedKeys.add(bookingKey)
  }

  clearCart()
}
