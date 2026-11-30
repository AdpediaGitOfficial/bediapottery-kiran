/** What a cart line needs to say about its split (every field may be missing). */
type SplitItem = {
  wheelPottery?: number | null;
  handBuild?: number | null;
  price?: number | null;
  currency?: string | null;
  workshopType?: string | null;
};

const count = (value?: number | null) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * True for a line that carries a wheel / handbuilding split: corporate events and
 * the adult birthday package. A Family line also stores those counts, but as its
 * total head count rather than a split, so it is left to its own wording.
 */
export function hasTechniqueSplit(item: SplitItem): boolean {
  if (item.workshopType === "family") return false;
  return count(item.wheelPottery) > 0 || count(item.handBuild) > 0;
}

/**
 * "x 12 Wheel Pottery AED 249.00 / x 6 Handbuilding AED 249.00 / 18 guests in
 * total" - how many guests chose each technique, so the customer can check the
 * split before paying. Prices are per person and the same for both techniques.
 */
export default function TechniqueSplit({ item }: { item: SplitItem }) {
  const wheel = count(item.wheelPottery);
  const hand = count(item.handBuild);
  const price = Number(item.price ?? 0).toFixed(2);

  return (
    <div className="space-y-1 text-sm text-gray-500">
      {wheel > 0 && (
        <p>
          x {wheel} Wheel Pottery
          <span className="ml-1">
            {item.currency} {price}
          </span>
        </p>
      )}
      {hand > 0 && (
        <p>
          x {hand} Handbuilding
          <span className="ml-1">
            {item.currency} {price}
          </span>
        </p>
      )}
      <p className="text-black">
        {wheel + hand} {wheel + hand === 1 ? "guest" : "guests"} in total
      </p>
    </div>
  );
}
