import GiftCardHero from "@/components/giftcard/GiftCardHeroCoupon";
import { validateGiftData } from "@/services/gift.service";
import VoucherUnavailable, {
  classifyVoucherError,
} from "@/components/giftcard/VoucherUnavailable";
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
      return <VoucherUnavailable problem={classifyVoucherError(error)} />;
    }
  }

  // No reference in the link at all.
  return <VoucherUnavailable problem="invalid" />;
}
