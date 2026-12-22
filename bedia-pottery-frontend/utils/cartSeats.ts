import { slotsOverlap } from '@/utils/slotTimes'

/**
 * The studio is one room. Regular workshops (Kids, Adults, Family) share ONE pool of
 * 12 seats whatever their category; an event (birthday, corporate) needs the time to
 * itself. These are the website's copies of the server's rules (`studioRules`), used
 * to tell the customer at the moment they add to the cart, and to count the seats
 * already sitting in their own cart. The server still checks everything at checkout.
 */
export const STANDARD_SLOT_CAPACITY = 12

/** The parts of a cart line (guest or server) these rules need. */
export interface SeatLine {
  bookingType?: string
  workshopType?: string
  bookingDate?: string
  startTime?: string
  endTime?: string
  people?: number
}

function dateOnly(date?: string) {
  return date ? date.split('T')[0].trim() : ''
}

export function isEventLine(line: { bookingType?: string }): boolean {
  return String(line.bookingType ?? '').trim().toLowerCase() === 'events'
}

/** A dated, non-event, non-gift line: the kind that shares the room's 12 seats. */
export function isRegularLine(line: SeatLine): boolean {
  return Boolean(line.bookingDate) && line.bookingType !== 'gift' && !isEventLine(line)
}

/**
 * Whether adding the same session again may simply grow the existing line.
 * Family lines are two party prices (never merged), events and gifts stand alone.
 */
export function isMergeable(line: SeatLine): boolean {
  return isRegularLine(line) && line.workshopType !== 'family'
}

/**
 * Seats the customer's own cart already holds at times that overlap `candidate`'s on
 * the same day, in regular workshops of any category. Lines for the very same session
 * count too: they are seats the customer is holding all the same.
 */
export function seatsHeldInCart(lines: SeatLine[], candidate: SeatLine): number {
  if (!isRegularLine(candidate)) return 0
  const date = dateOnly(candidate.bookingDate)

  return lines.reduce((total, line) => {
    if (!isRegularLine(line)) return total
    if (dateOnly(line.bookingDate) !== date) return total
    if (!slotsOverlap(line, candidate)) return total
    return total + Math.max(0, Number(line.people) || 0)
  }, 0)
}

/** The seats still free after the studio's bookings and this customer's own cart. */
export function seatsLeftAfterCart(serverRemaining: number, held: number): number {
  return Math.max(0, serverRemaining - held)
}

/** The sentence shown when a customer asks for more seats than are left. */
export function notEnoughSeatsMessage(left: number, held: number): string {
  const inCart = held > 0 ? ` (${held} already in your cart)` : ''

  if (left <= 0) {
    return held > 0
      ? 'Your cart already holds all the seats left at this time. Please choose another time.'
      : 'This time slot is unavailable. Please choose another time.'
  }

  return `Only ${left} ${left === 1 ? 'seat is' : 'seats are'} left at this time${inCart}.`
}
