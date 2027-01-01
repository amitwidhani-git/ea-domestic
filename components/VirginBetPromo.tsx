import PromoBanner from "@/components/PromoBanner";

export default function VirginBetPromo() {
  return (
    <PromoBanner
      id="virginbet"
      name="Virgin Bet"
      logo="/virginbet-logo.png"
      logoClass="h-9 w-auto sm:h-11"
      headline={
        <>
          Bet £10, <span className="text-[#E10A0A]">Get £30 in Free Bets</span>
        </>
      }
      terms={
        <>
          New members only. £10+ bet on sports (ex. virtuals) at 1.5 min odds, settled within 14 days.
          Free Bets: accepted in 7 days, valid 7 days; £20 use on sportsbook, £10 on Bet Builder. Stake
          not returned. T&amp;Cs + deposit exclusions apply. Bet Responsibly. Gamcare.org. 18+
        </>
      }
    />
  );
}
