import Link from "next/link";
import { CheckCircle2, House, Mail } from "lucide-react";

export interface RedeemedBooking {
  bookingNumber?: string;
  workshopTitle?: string;
  bookingDate?: string;
  slot?: { startTime?: string; endTime?: string };
  totalPeople?: number;
  recipientName?: string;
  recipientEmail?: string;
  items?: Array<{ optionTitle?: string }>;
}

interface RedeemedConfirmationProps {
  booking: RedeemedBooking;
  voucherCode: string;
}

/** "2026-12-12" (or a full ISO date) -> "Saturday, 12 December 2026". */
export function formatRedeemedDate(value?: string): string {
  if (!value) return "";
  const day = String(value).slice(0, 10);
  const parsed = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatRedeemedTime(slot?: RedeemedBooking["slot"]): string {
  if (!slot?.startTime) return "";
  return slot.endTime ? `${slot.startTime} - ${slot.endTime}` : slot.startTime;
}

/**
 * Shown right after a voucher is redeemed. A redemption is not a payment, so
 * there is no order for the payment success page to load; this screen is built
 * from what the redeem call returned.
 */
export default function RedeemedConfirmation({
  booking,
  voucherCode,
}: RedeemedConfirmationProps) {
  const packageName = (booking.items || [])
    .map((item) => item.optionTitle)
    .filter(Boolean)
    .join(", ");

  const rows: Array<[string, string]> = [
    ["Confirmation number", booking.bookingNumber || ""],
    ["Workshop", booking.workshopTitle || ""],
    ["Package", packageName],
    ["Date", formatRedeemedDate(booking.bookingDate)],
    ["Time", formatRedeemedTime(booking.slot)],
    ["Guests", booking.totalPeople ? String(booking.totalPeople) : ""],
    ["Voucher code", voucherCode],
    ["Payment", "Gift Voucher Redeemed"],
  ].filter(([, value]) => value) as Array<[string, string]>;

  return (
    <main className="min-h-screen bg-[#fcfbf9] text-[#0D463D]">
      <section className="page-wrapper px-[17px] py-12 md:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#0D463D] text-white">
            <CheckCircle2 className="h-9 w-9" />
          </div>

          <p className="mt-8 text-sm uppercase tracking-[0.25em] text-[#0D463D]/70">
            Gift Voucher Redeemed
          </p>
          <h1 className="mt-3 text-4xl font-serif leading-tight sm:text-5xl">
            Your gift is booked!
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-gray-600 sm:text-lg">
            Your voucher has been redeemed and your session is confirmed. We look
            forward to seeing you at the studio.
          </p>
        </div>

        <div className="mx-auto mt-10 max-w-3xl border border-[#e5e1d8] bg-white p-6 sm:p-10">
          <div className="flex items-center justify-between border-b border-[#e5e1d8] pb-5">
            <h2 className="text-xl font-semibold text-black">Your booking</h2>
            <span className="rounded-full bg-[#e6efe9] px-3 py-1 text-sm font-medium text-[#0D463D]">
              Confirmed
            </span>
          </div>

          <dl>
            {rows.map(([label, value]) => (
              <div
                key={label}
                className="flex items-start justify-between gap-6 border-b border-[#f0ede6] py-4 text-sm last:border-b-0 sm:text-base"
              >
                <dt className="text-gray-500">{label}</dt>
                <dd className="text-right font-medium text-black break-words">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mx-auto mt-6 flex max-w-3xl items-start gap-3 bg-[#e6efe9] p-5 text-sm leading-6 text-[#0D463D] sm:text-base">
          <Mail className="mt-1 h-5 w-5 shrink-0" />
          <p>
            A confirmation email
            {booking.recipientEmail ? (
              <>
                {" "}
                has been sent to{" "}
                <strong className="break-all">{booking.recipientEmail}</strong>
              </>
            ) : (
              " has been sent"
            )}
            . If you can&apos;t find it, please check your Spam folder.
          </p>
        </div>

        <div className="mt-10 flex justify-center">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[#0D463D] px-6 py-3.5 font-medium text-[#0D463D] transition-colors hover:bg-[#0D463D] hover:text-white"
          >
            <House className="h-4 w-4" />
            Back to home
          </Link>
        </div>
      </section>
    </main>
  );
}
