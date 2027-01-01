import PromoCarousel from "@/components/PromoCarousel";
import BetfredPromo from "@/components/BetfredPromo";
import LivescorebetPromo from "@/components/LivescorebetPromo";
import MatchbookPromo from "@/components/MatchbookPromo";

/** Top-of-page partner banner: Betfred, LiveScoreBet and Matchbook. */
export default function TopPromoCarousel() {
  return (
    <PromoCarousel
      label="Partner offers"
      slides={[
        { id: "betfred", node: <BetfredPromo /> },
        { id: "livescorebet", node: <LivescorebetPromo /> },
        { id: "matchbook", node: <MatchbookPromo /> },
      ]}
    />
  );
}
