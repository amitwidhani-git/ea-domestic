import PromoCarousel from "@/components/PromoCarousel";
import VirginBetPromo from "@/components/VirginBetPromo";
import BetwayPromo from "@/components/BetwayPromo";
import Bet10Promo from "@/components/Bet10Promo";
import GrosvenorPromo from "@/components/GrosvenorPromo";

/** Foot-of-page partner banner: Virgin Bet (first, as before), Betway, 10bet and Grosvenor,
 *  working the same way as the top carousel. */
export default function FooterPromoCarousel() {
  return (
    <PromoCarousel
      label="More partner offers"
      slides={[
        { id: "virginbet", node: <VirginBetPromo /> },
        { id: "betway", node: <BetwayPromo /> },
        { id: "10bet", node: <Bet10Promo /> },
        { id: "grosvenor", node: <GrosvenorPromo /> },
      ]}
    />
  );
}
