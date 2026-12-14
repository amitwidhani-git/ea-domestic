import PromoBanner from "@/components/PromoBanner";

export default function MatchbookPromo() {
  return (
    <PromoBanner
      id="matchbook"
      name="Matchbook"
      logo="/matchbook-logo.png"
      logoClass="h-9 w-auto sm:h-14"
      compactLogo
      headline={
        <>
          <span className="text-[#E5383A]">20% Rebate on Losses</span> Up to £1,000
        </>
      }
      terms={
        <>
          New customers only. Bonus code &apos;REBATE20&apos;. 20% rebate on Overall Qualifying Losses on
          Matchbook Exchange markets only, recorded within 30 days of registration. Losses on Multiples, Bet
          Builders, Casino or other products are excluded. Losses are calculated per event as a whole: max
          qualifying loss £1,000 per event, any excess is not carried over. Loss figure is before commission.
          Full Terms Apply. 18+ GambleAware.org.
        </>
      }
    />
  );
}
