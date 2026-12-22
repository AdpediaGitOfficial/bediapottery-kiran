const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";

/** What the server returns for a redeemed voucher's link (see redemptionReceiptUseCase). */
export type RedemptionReceiptResult =
  | {
      status: "upcoming";
      receipt: {
        bookingNumber: string;
        workshopTitle: string;
        bookingDate: string;
        startTime?: string;
        endTime?: string;
        guests?: number;
        firstName: string;
        /** Partly hidden, e.g. "BP9F...C7". */
        voucherCode: string;
        /** Partly hidden, e.g. "so***@gmail.com". */
        email: string;
      };
    }
  | { status: "completed"; bookingDate?: string }
  | { status: "cancelled" };

/**
 * The receipt for a redeemed voucher's link, or null when there is none.
 * Any failure (network, 404, bad data) is null, so the page falls back to its
 * ordinary "already redeemed" message.
 */
export async function fetchRedemptionReceipt(
  bookingId: string
): Promise<RedemptionReceiptResult | null> {
  if (!API_BASE_URL) return null;
  try {
    const res = await fetch(
      `${API_BASE_URL}/workshop/redeem/receipt/${encodeURIComponent(bookingId)}`,
      { method: "GET", cache: "no-store" }
    );
    if (!res.ok) return null;
    const raw = await res.json().catch(() => null);
    const result = raw?.result;
    if (
      result?.status === "upcoming" ||
      result?.status === "completed" ||
      result?.status === "cancelled"
    ) {
      return result as RedemptionReceiptResult;
    }
    return null;
  } catch {
    return null;
  }
}
