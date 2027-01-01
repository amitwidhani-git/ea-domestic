/**
 * One display-name map for bookmakers across the site. Keys are both the
 * odds-feed keys (e.g. "betano_uk") and our affiliate ids (e.g. "betano"),
 * so a row, its button and any CTA always name the bookmaker the same way.
 */
const DISPLAY_NAMES: Record<string, string> = {
  betfair_ex_uk: "Betfair Exchange",
  betfair_sb_uk: "Betfair Sportsbook",
  bet365: "Bet365",
  williamhill: "William Hill",
  skybet: "Sky Bet",
  coral: "Coral",
  ladbrokes: "Ladbrokes",
  paddypower: "Paddy Power",
  betway: "Betway",
  boylesports: "BoyleSports",
  unibet_uk: "Unibet",
  grosvenor: "Grosvenor Sport",
  livescorebet: "LiveScore Bet",
  matchbook: "Matchbook",
  casumo: "Casumo",
  betano_uk: "Betano",
  betano: "Betano",
  "10bet": "10Bet",
  copybet: "CopyBet",
  virginbet: "Virgin Bet",
  spreadex: "Spreadex",
  betfred_uk: "Betfred",
  betfred: "Betfred",
};

export function bookmakerName(key: string): string {
  return DISPLAY_NAMES[key] ?? key.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/**
 * Betting exchanges (punters bet against each other; commission on winnings). Their prices run a
 * little higher than bookmakers', so they get their own "Exchange" column instead of competing in
 * the bookmaker one. Keys as in the odds feed and affiliate ids.
 */
const EXCHANGES = new Set(["matchbook", "betfair_ex_uk"]);
export const isExchange = (bookmaker: string) => EXCHANGES.has(bookmaker);
