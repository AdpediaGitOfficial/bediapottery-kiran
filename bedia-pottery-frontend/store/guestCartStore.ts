
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { BookingData } from '@/types'
import { isMergeable } from '@/utils/cartSeats'

export interface GuestCartDisplayInfo {
  workshopTitle: string
  optionTitle: string
  price: number
  subtotal: number
  currency: string
  bannerImage: string
  image?: string
  handBuild?: number
  startTime?: string
  endTime?: string
  wheelPottery?: number
}

export interface GuestCartItem {
  id: string
  bookingData: Omit<BookingData, 'userId'>
  display: GuestCartDisplayInfo
}

/**
 * What `addOrMergeItem` did: put a new line in the cart, grew a line already there,
 * or refused a repeat that may not be merged (family and event lines).
 */
export type AddOrMergeResult =
  | { status: 'added'; totalPeople: number }
  | { status: 'merged'; totalPeople: number }
  | { status: 'duplicate'; totalPeople: number }

interface GuestCartStore {
  items: GuestCartItem[]
  addItem: (item: Omit<GuestCartItem, 'id'>) => boolean
  addOrMergeItem: (item: Omit<GuestCartItem, 'id'>) => AddOrMergeResult
  removeItem: (index: number) => void
  clearCart: () => void
  getItemCount: () => number
}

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
 * IMPORTANT:
 *
 * Only these 4 values determine whether an item is already
 * in the cart:
 *
 * workshop + date + startTime + endTime
 *
 * optionId, optionTitle, people, price, etc. are ignored.
 */
function getDuplicateKey(
  bookingData: Partial<BookingData> & {
    workshopId?: unknown
    bookingDate?: string
    startTime?: string
    endTime?: string
  }
) {
  if (bookingData.bookingType === 'gift') {
    return crypto.randomUUID()
  }

  const workshopId = normalizeWorkshopId(bookingData.workshopId)
  const date = normalizeDate(bookingData.bookingDate)
  const clayType = bookingData.optionId || 'default'
  const startTime = normalizeTime(bookingData.startTime)
  const endTime = normalizeTime(bookingData.endTime)

  return [
    workshopId,
    date,
    startTime,
    clayType,
    endTime,
  ].join('|')
}

function dispatchCartUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('cart:updated'))
  }
}

export const useGuestCartStore = create<GuestCartStore>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: item => {
        const newKey = getDuplicateKey(item.bookingData)

        const isDuplicate = get().items.some(existingItem => {
          const existingKey = getDuplicateKey(
            existingItem.bookingData
          )

          return existingKey === newKey
        })

        if (isDuplicate) {
          return false
        }

        set(state => ({
          items: [
            ...state.items,
            {
              ...item,
              id: crypto.randomUUID(),
            },
          ],
        }))

        dispatchCartUpdated()

        return true
      },

      /**
       * Like `addItem`, but the same session added again (same workshop, date, time
       * and clay) grows the line already in the cart instead of being refused: the
       * guests and the price are added to it. Family and event lines are never
       * merged, so a repeat of those is still reported as a duplicate.
       */
      addOrMergeItem: item => {
        const newKey = getDuplicateKey(item.bookingData)

        const existingIndex = get().items.findIndex(
          existingItem =>
            getDuplicateKey(existingItem.bookingData) === newKey
        )

        if (existingIndex === -1) {
          get().addItem(item)

          return {
            status: 'added',
            totalPeople: item.bookingData.people,
          }
        }

        const existing = get().items[existingIndex]

        if (!isMergeable(item.bookingData)) {
          return {
            status: 'duplicate',
            totalPeople: existing.bookingData.people,
          }
        }

        const totalPeople =
          existing.bookingData.people + item.bookingData.people

        set(state => ({
          items: state.items.map((existingItem, index) =>
            index === existingIndex
              ? {
                  ...existingItem,
                  bookingData: {
                    ...existingItem.bookingData,
                    people: totalPeople,
                  },
                  display: {
                    ...existingItem.display,
                    subtotal:
                      existingItem.display.subtotal +
                      item.display.subtotal,
                  },
                }
              : existingItem
          ),
        }))

        dispatchCartUpdated()

        return { status: 'merged', totalPeople }
      },

      removeItem: index => {
        set(state => ({
          items: state.items.filter((_, i) => i !== index),
        }))

        dispatchCartUpdated()
      },

      clearCart: () => {
        set({ items: [] })
        dispatchCartUpdated()
      },

      getItemCount: () => get().items.length,
    }),
    {
      name: 'guest-cart-storage',
    }
  )
)
