import Link from "next/link";
import { AlertCircle, House, Link2Off, TicketCheck, TicketX } from "lucide-react";

export type VoucherProblem = "redeemed" | "expired" | "invalid";

/**
 * Tells the three "this link cannot be used" cases apart. The server's
 * validation error carries the reason in its message.
 */
export function classifyVoucherError(error: unknown): VoucherProblem {
  const message = String((error as Error)?.message || "").toLowerCase();
  if (message.includes("already been redeemed")) return "redeemed";
  if (message.includes("expired")) return "expired";
  return "invalid";
}

const COPY: Record<
  VoucherProblem,
  {
    badge: string;
    title: string;
    body: string;
    note: string;
    statusTitle: string;
    status: string;
  }
> = {
  redeemed: {
    badge: "Gift Voucher",
    title: "This gift voucher has already been redeemed.",
    body: "A session has already been booked with this voucher, and a confirmation email was sent. Each voucher can be used once.",
    note: "If you think this is a mistake, please contact us and we will be happy to help.",
    statusTitle: "Already Redeemed",
    status: "Gift Voucher Redeemed",
  },
  expired: {
    badge: "Gift Voucher",
    title: "This gift voucher has expired.",
    body: "The validity period of this voucher has ended, so it can no longer be redeemed online.",
    note: "Please contact us and we will be happy to help.",
    statusTitle: "Voucher Expired",
    status: "Expired",
  },
  invalid: {
    badge: "Link Verification Failed",
    title: "This redemption link is invalid.",
    body: "We could not verify your gift information. This can happen if the link has expired or was modified accidentally.",
    note: "Please double-check the link in your original gift email. If you believe this is a technical error, contact us and we will help.",
    statusTitle: "Voucher Not Found",
    status: "Invalid or Expired Token",
  },
};

export default function VoucherUnavailable({
  problem,
}: {
  problem: VoucherProblem;
}) {
  const copy = COPY[problem];
  const Icon =
    problem === "redeemed" ? TicketCheck : problem === "expired" ? TicketX : Link2Off;
  const isError = problem === "invalid";

  return (
    <main className="min-h-screen bg-[#fcfbf9] text-[#0D463D] overflow-hidden">
      <section className="relative flex min-h-[calc(100dvh-140px)] items-center">
        <div className="page-wrapper relative z-10 w-full">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#d9e6dc] bg-white/70 px-4 py-2 text-sm font-medium shadow-sm">
                <AlertCircle
                  className={`h-4 w-4 ${isError ? "text-[#8d2f1b]" : "text-[#0D463D]"}`}
                />
                {copy.badge}
              </div>

              <h1 className="mt-6 text-4xl font-serif leading-tight tracking-tight sm:text-5xl lg:text-6xl">
                {copy.title}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-gray-600 sm:text-lg">
                {copy.body}
              </p>
              <p className="mt-3 max-w-xl text-sm leading-6 text-gray-500">
                {copy.note}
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
                      Voucher Status
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold text-gray-900">
                      {copy.statusTitle}
                    </h2>
                  </div>
                  <div
                    className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-md ${
                      isError ? "bg-red-500" : "bg-[#0D463D]"
                    }`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                </div>

                <div className="mt-6 space-y-4 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Checked date</span>
                    <span className="font-medium">
                      {new Date().toLocaleDateString("en-GB")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Status</span>
                    <span
                      className={`font-medium ${isError ? "text-red-600" : "text-[#0D463D]"}`}
                    >
                      {copy.status}
                    </span>
                  </div>
                </div>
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
