import PromoBanner from "@/components/PromoBanner";

export default function BetwayPromo() {
  return (
    <PromoBanner
      id="betway"
      name="Betway"
      logo="/betway-logo.png"
      logoClass="h-6 w-auto sm:h-8"
      headline={
        <>
          Bet £10 <span className="text-[#009900]">Get £40 in Free Bets</span>
        </>
      }
      terms={
        <>
          New customers only. Place a min £10 pre-event bet at min odds of 2.0. £40 worth of Free Bet
          Tokens awarded on bet settlement. 4 x £10 each with betting restrictions. 7 day expiry. Debit
          Card deposits only (exclusions apply). 18+ GambleAware.org. Bet The Responsible Way. Full Terms
          apply.
        </>
      }
    />
  );
}
