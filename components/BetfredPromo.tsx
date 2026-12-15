import PromoBanner from "@/components/PromoBanner";

export default function BetfredPromo() {
  return (
    <PromoBanner
      id="betfred"
      name="Betfred"
      logo="/betfred-logo.png"
      logoClass="h-6 w-auto sm:h-7"
      headline={
        <>
          <span className="text-[#F0233A]">Get £50 in Free Bets</span> When You Bet £10
        </>
      }
      terms={
        <>
          New customers only. Register, deposit with a Debit Card, and place a first bet of £10+ at Evens
          (2.0)+ on Sports, to be settled within 7 days, to get £30 in Sports Free Bets and £20 in Bet
          Builder Free Bets within 24 hours of settlement. 7-day expiry. Eligibility &amp; payment
          exclusions apply. Full Terms Apply. 18+ GambleAware.org.
        </>
      }
    />
  );
}
