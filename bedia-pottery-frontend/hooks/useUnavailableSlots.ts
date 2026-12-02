import { useEffect, useMemo, useRef, useState } from 'react'
import { getPotteryCapacity } from '@/services/avaliablity.service'

interface SlotRef {
  _id: string
  startTime: string
  endTime: string
}

/** slot id -> why it is unavailable (FULL, BOOKED or CLOSED). */
export type UnavailableReasons = Record<string, string>

/**
 * Which of a day's time slots are unavailable right now.
 *
 * One booking owns a time window: as soon as a slot is taken (confirmed, or being
 * paid for by someone else) nobody else can book it. This asks the server about
 * every slot of the chosen day, and asks again every `refreshMs` while the page
 * is open and visible, so a slot taken by another visitor is marked unavailable
 * without a reload. The server still refuses a taken slot at booking time, so
 * this only keeps the page honest.
 *
 * A slot whose status cannot be fetched is treated as available (the booking
 * itself is checked again on the server).
 */
export function useUnavailableSlotReasons(
  date: string,
  slots: SlotRef[],
  bookingType?: string,
  refreshMs = 30000,
): UnavailableReasons {
  const [unavailable, setUnavailable] = useState<UnavailableReasons>({})
  const slotsRef = useRef(slots)
  slotsRef.current = slots
  const slotsKey = slots.map((s) => `${s._id}|${s.startTime}|${s.endTime}`).join(',')

  useEffect(() => {
    if (!date || !slotsKey) {
      setUnavailable({})
      return
    }

    let cancelled = false

    const load = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return

      const results = await Promise.all(
        slotsRef.current.map(async (slot) => {
          try {
            const res = await getPotteryCapacity({
              bookingDate: date,
              startTime: slot.startTime,
              endTime: slot.endTime,
              ...(bookingType ? { bookingType } : {}),
            })
            const closed = !!res?.result && res.result.remainingCapacity <= 0
            // An older server sends no reason: treat it as before ("fully booked").
            return { id: slot._id, unavailable: closed, code: res?.result?.reasonCode || 'FULL' }
          } catch {
            return { id: slot._id, unavailable: false, code: 'FULL' }
          }
        }),
      )

      if (!cancelled) {
        const next: UnavailableReasons = {}
        results.filter((r) => r.unavailable).forEach((r) => {
          next[r.id] = r.code
        })
        setUnavailable((current) => {
          const a = Object.keys(current)
          const b = Object.keys(next)
          return a.length === b.length && a.every((id) => current[id] === next[id]) ? current : next
        })
      }
    }

    load()
    const timer = setInterval(load, refreshMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [date, slotsKey, bookingType, refreshMs])

  return unavailable
}

/** The ids only, for callers that do not show a reason. */
export function useUnavailableSlots(
  date: string,
  slots: SlotRef[],
  bookingType?: string,
  refreshMs = 30000,
): string[] {
  const reasons = useUnavailableSlotReasons(date, slots, bookingType, refreshMs)
  return useMemo(() => Object.keys(reasons), [reasons])
}
