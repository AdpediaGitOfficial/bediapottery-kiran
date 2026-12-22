import Link from "next/link";
import { CheckCircle2, CalendarX2, House, Sparkles } from "lucide-react";
import type { RedemptionReceiptResult } from "@/services/redemptionReceipt.service";
import { formatRedeemedDate } from "./RedeemedConfirmation";

const CONTACT_EMAIL = "booking@bediapottery.ae";

function Row({ label, value }: { label: string; value?: string | number }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-900 break-words">
        {value}
      </span>
    </div>
  );
}

/**
 * Shown when a redeemed voucher's link is reopened. It holds only what is safe
 * for anyone with the link (the buyer included): no phone, address or full email.
 */
export default function RedemptionReceipt({
  result,
}: {
  result: RedemptionReceiptResult;
}) {
  const upcoming = result.status === "upcoming" ? result.receipt : null;

  const badge = "Gift Voucher";
  let title = "Your gift voucher has been redeemed.";
  let body =
    "Your session is booked. Show the booking number below at the studio if you are asked for a reference.";
  let note = `Can't find your confirmation email? Check your spam folder, or contact us at ${CONTACT_EMAIL} with your booking number.`;
  let statusTitle = "Redeemed";
  let Icon = CheckCircle2;

  if (result.status === "completed") {
    title = "Thank you for visiting Bedia Pottery.";
    body = `This voucher was used for a workshop${
      result.bookingDate ? ` on ${formatRedeemedDate(result.bookingDate)}` : ""
    }. We hope you had a wonderful time.`;
    note = "We would love to see you again soon.";
    statusTitle = "Workshop Completed";
    Icon = Sparkles;
  } else if (result.status === "cancelled") {
    title = "This session has been cancelled.";
    body =
      "The session booked with this voucher was cancelled. If you did not expect this, please get in touch and we will help you.";
    note = `Contact us at ${CONTACT_EMAIL} and we will be happy to help.`;
    statusTitle = "Session Cancelled";
    Icon = CalendarX2;
  }

  const time = upcoming?.startTime
    ? upcoming.endTime
      ? `${upcoming.startTime} - ${upcoming.endTime}`
      : upcoming.startTime
    : "";

  return (
    <main className="min-h-screen bg-[#fcfbf9] text-[#0D463D] overflow-hidden">
      <section className="relative flex min-h-[calc(100dvh-140px)] items-center">
        <div className="page-wrapper relative z-10 w-full">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#d9e6dc] bg-white/70 px-4 py-2 text-sm font-medium shadow-sm">
                <CheckCircle2 className="h-4 w-4 text-[#0D463D]" />
                {badge}
              </div>

              <h1 className="mt-6 text-4xl font-serif leading-tight tracking-tight sm:text-5xl lg:text-6xl">
                {title}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-gray-600 sm:text-lg">
                {body}
              </p>
              <p className="mt-3 max-w-xl text-sm leading-6 text-gray-500">
                {note}
              </p>

              <div className="mt-8 flex w-full flex-col gap-4 sm:flex-row">
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[#0D463D] px-6 py-3.5 font-medium text-[#0D463D] transition-colors hover:bg-[#0D463D] hover:text-white"
                >
                  <House className="h-4 w-4" />
                  Back to home
                </Link>
              </div>
            </div>

            <div className="relative">
              <div className="relative rounded-[2rem] border border-[#d9e6dc] bg-white/80 p-6 shadow-[0_20px_60px_rgba(13,70,61,0.12)] backdrop-blur sm:p-8">
                <div className="flex items-center justify-between border-b border-[#d9e6dc] pb-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.2em] text-[#0D463D]/70">
                      Redemption Receipt
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold text-gray-900">
                      {statusTitle}
                    </h2>
                  </div>
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0D463D] text-white shadow-md">
                    <Icon className="h-6 w-6" />
                  </div>
                </div>

                {upcoming && (
                  <div className="mt-6 space-y-4 text-sm">
                    <div className="rounded-xl bg-[#f1f6f2] px-4 py-3">
                      <p className="text-xs uppercase tracking-[0.15em] text-[#0D463D]/70">
                        Booking number
                      </p>
                      <p
                        className="mt-1 text-xl font-semibold tracking-wide text-[#0D463D] break-all"
                        data-testid="receipt-booking-number"
                      >
                        {upcoming.bookingNumber}
                      </p>
                    </div>
                    <Row label="Workshop" value={upcoming.workshopTitle} />
                    <Row
                      label="Date"
                      value={formatRedeemedDate(upcoming.bookingDate)}
                    />
                    <Row label="Time" value={time} />
                    <Row label="Guests" value={upcoming.guests} />
                    <Row label="Booked for" value={upcoming.firstName} />
                    <Row label="Voucher" value={upcoming.voucherCode} />
                    <Row label="Confirmation sent to" value={upcoming.email} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#d9e6dc] opacity-70 blur-3xl" />
          <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-[#efe2cc] opacity-70 blur-3xl" />
        </div>
      </section>
    </main>
  );
}
