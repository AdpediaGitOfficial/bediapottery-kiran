import GiftCardHero from "@/components/giftcard/GiftCardHeroCoupon";
import { validateGiftData } from "@/services/gift.service";
import VoucherUnavailable, {
  classifyVoucherError,
} from "@/components/giftcard/VoucherUnavailable";
import RedemptionReceipt from "@/components/giftcard/RedemptionReceipt";
import { fetchRedemptionReceipt } from "@/services/redemptionReceipt.service";
interface RedeemPageProps {
  searchParams: Promise<{
    ref?: string;
  }>;
}

export default async function RedeemPage({ searchParams }: RedeemPageProps) {
  const { ref } = await searchParams;
  if (ref) {
    try {
      const gift = await validateGiftData(ref);

      return (
        <main className="min-h-screen bg-[#fcfbf9] text-[#0D463D] overflow-hidden">
          <GiftCardHero bookingData={gift} />
        </main>
      );
    } catch (error) {
      const problem = classifyVoucherError(error);
      if (problem === "redeemed") {
        // Reopening a redeemed link shows the receipt; if there is none, the
        // ordinary "already redeemed" message below is shown as before.
        const receipt = await fetchRedemptionReceipt(ref);
        if (receipt) return <RedemptionReceipt result={receipt} />;
      }
      return <VoucherUnavailable problem={problem} />;
    }
  }

  // No reference in the link at all.
  return <VoucherUnavailable problem="invalid" />;
}
