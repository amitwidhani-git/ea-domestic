import PromoBanner from "@/components/PromoBanner";

export default function SpreadexPromo() {
  return (
    <PromoBanner
      id="spreadex"
      name="Spreadex"
      logo="/spreadex-logo.png"
      logoClass="h-7 w-auto sm:h-8"
      headline={
        <>
          <span className="text-[#E0443E]">£70 in Free Bets</span> When You Bet £10
        </>
      }
      terms={
        <>
          Join and Place a £10 fixed odds single or £10 each-way bet at minimum odds of 1/2 and, once your
          qualifying bet has been settled, get 3 x £10 free fixed odds bets. Open a sports spread betting
          account and also receive 3 x £5 Total Goals football spread bets, 3 x £5 Winning Favourites spread
          bets and a Horse To Win spread bet with up to £10 of free risk. Eligibility criteria apply. 18+
          www.gambleaware.org.
        </>
      }
    />
  );
}
