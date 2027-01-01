/**
 * Post-match report layout, matching the previews: the verdict and summary, the interactive market
 * chart, then the article (takeaways, then sections that each end with the charts they talk about),
 * then each team's next match as homepage fixture cards (the report's route to a bet). Used for
 * every published report.
 */

export interface ReportPlan {
  /** First section about the chances and the market (xG, EdgeIQ vs market, shots): gets the comparison chart and stats. */
  chances: number | null;
  /** First section about how the match unfolded (the live win chance, goals as they came): gets the timelines. */
  flow: number | null;
}

// The agent does not tag sections, so this reads the text: the heading and the body together.
const FLOW = /live win chance|win chance (rose|fell|reached|climbed|dropped)|minute by minute|\bled\b|never level|equalis/i;
const CHANCES = /\bxg\b|expected goals|the market|edgeiq|chances|shots/i;

export function planReport(sections: { heading: string; body: string }[]): ReportPlan {
  let flow: number | null = null, chances: number | null = null;
  sections.forEach((s, i) => { if (flow === null && FLOW.test(`${s.heading} ${s.body}`)) flow = i; });
  sections.forEach((s, i) => { if (chances === null && i !== flow && CHANCES.test(`${s.heading} ${s.body}`)) chances = i; });
  return { chances, flow };
}
