import { useEffect, useState } from 'react'
import { getCartLinesForSeats } from '@/utils/guestCart'
import { seatsHeldInCart } from '@/utils/cartSeats'

interface SlotTimes {
  startTime?: string
  endTime?: string
}

/**
 * How many seats the customer's own cart already holds at a time that overlaps the
 * chosen slot on the chosen day (regular workshops of any category share one pool of
 * 12 seats). A page takes this off the seats the server reports, so it shows what is
 * really left for this customer.
 *
 * It reads the browser cart for a guest and the server cart for a signed-in
 * customer, and again whenever the cart changes. A cart that cannot be read counts
 * as no seats: the server still checks everything at checkout.
 *
 * Pass `enabled = false` on pages for events, which never share their time.
 */
export function useCartSeats(
  date: string,
  slot: SlotTimes | null | undefined,
  enabled = true,
): number {
  const [held, setHeld] = useState(0)
  const startTime = slot?.startTime
  const endTime = slot?.endTime

  useEffect(() => {
    if (!enabled || !date || !startTime || !endTime) {
      setHeld(0)
      return
    }

    let cancelled = false

    const load = async () => {
      try {
        const lines = await getCartLinesForSeats()
        if (cancelled) return
        setHeld(
          seatsHeldInCart(lines, {
            bookingType: 'pottery',
            bookingDate: date,
            startTime,
            endTime,
          }),
        )
      } catch {
        if (!cancelled) setHeld(0)
      }
    }

    load()
    window.addEventListener('cart:updated', load)

    return () => {
      cancelled = true
      window.removeEventListener('cart:updated', load)
    }
  }, [date, startTime, endTime, enabled])

  return held
}
