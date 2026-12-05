"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { checkOrderPayment } from "@/services/order.service";

const ATTEMPTS = 6;
const WAIT_MS = 5000;
/** The "please hold" line only shows if confirming takes longer than this, so a quick confirmation never flashes it. */
const HOLD_MESSAGE_AFTER_MS = 2000;
const CONTACT_EMAIL = "booking@bediapottery.ae";

type Phase = "checking" | "paid" | "slow";

/**
 * The top of the success page: the "Your Order" row with its payment badge, and a
 * short message about the booking being confirmed.
 *
 * Right after payment it asks the server to check the order with Stripe, so the
 * booking is confirmed and the confirmation email goes out without waiting for the
 * server's own scheduled check. It asks a few times while the order is pending and
 * refreshes the page once it is paid.
 *
 * It only says what is known: "Paid" and "Booking confirmed" appear only once the
 * server reports the order as paid. If that takes long, it says so plainly and
 * never claims the payment was received.
 */
export function PaymentStatus({
  orderId,
  initialPaid,
  email,
}: {
  orderId?: string;
  initialPaid: boolean;
  email?: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initialPaid ? "paid" : "checking");
  const [showHold, setShowHold] = useState(false);
  // An order that was already paid when the page opened needs no message at all.
  const [startedUnpaid] = useState(!initialPaid);

  useEffect(() => {
    if (initialPaid || !orderId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const run = async (attempt: number) => {
      const status = await checkOrderPayment(orderId);
      if (cancelled) return;
      if (status === "paid") {
        setPhase("paid");
        router.refresh();
        return;
      }
      if (status === "not-found" || attempt + 1 >= ATTEMPTS) {
        setPhase("slow");
        return;
      }
      timer = setTimeout(() => void run(attempt + 1), WAIT_MS);
    };

    void run(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, initialPaid, router]);

  useEffect(() => {
    if (phase !== "checking") return;
    const timer = setTimeout(() => setShowHold(true), HOLD_MESSAGE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const box =
    "flex items-start gap-3 rounded-sm border px-4 py-4 text-sm sm:text-base";

  let message: React.ReactNode = null;
  if (phase === "paid" && startedUnpaid) {
    message = (
      <div className={`${box} border-[#0D463D]/30 bg-[#0D463D]/5 text-black`}>
        <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-[#0D463D]" />
        <p>
          <span className="font-semibold">Booking confirmed.</span>{" "}
          {email
            ? `We'll email your confirmation to ${email}.`
            : "We'll email your confirmation shortly."}
        </p>
      </div>
    );
  } else if (phase === "checking" && showHold) {
    message = (
      <div className={`${box} border-[#e5e1d8] bg-[#f6f4ee] text-black`}>
        <Loader2
          size={22}
          className="mt-0.5 shrink-0 animate-spin text-[#0D463D]"
        />
        <p>
          <span className="font-semibold">
            Please hold on while we confirm your booking.
          </span>{" "}
          Please don&apos;t close this window.
        </p>
      </div>
    );
  } else if (phase === "slow") {
    message = (
      <div className={`${box} border-[#e5e1d8] bg-[#f6f4ee] text-black`}>
        <p>
          <span className="font-semibold">
            We&apos;re still confirming your payment.
          </span>{" "}
          This can take a few minutes. Please don&apos;t pay again. If you
          haven&apos;t received a confirmation email within 10 minutes, please
          contact us at{" "}
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="font-medium text-[#0D463D] underline"
          >
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <>
      {/* The space is kept while the order is being confirmed, so the page does not jump. */}
      {startedUnpaid && (
        <div className="mb-6 min-h-[76px]" role="status" aria-live="polite">
          {message}
        </div>
      )}

      {/* Header / Status */}
      <div className="flex justify-between items-end mb-8 border-b border-gray-200 pb-7">
        <span className="text-black font-medium">Your Order</span>
        {phase === "paid" ? (
          <span className="inline-flex items-center gap-2 text-[#0D463D] font-medium">
            <svg
              width="25"
              height="25"
              viewBox="0 0 33 33"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect width="33" height="33" fill="#0D463D" />
              <path
                d="M11.8145 16.5009L14.9345 19.6209L21.1855 13.3809"
                stroke="white"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Paid
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 text-gray-600 font-medium">
            {phase === "checking" && (
              <Loader2 size={20} className="animate-spin" />
            )}
            {phase === "checking" ? "Confirming…" : "Awaiting confirmation"}
          </span>
        )}
      </div>
    </>
  );
}
