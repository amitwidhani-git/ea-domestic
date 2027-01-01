/**
 * Works out what each of the agent's preview sections is about from its heading, so the page can
 * end the right section with the right thing: the result section with the pick's best price, the
 * goals section with the goal expectations chart.
 *
 * The agent does not tag sections yet and its order varies (goals first in some previews, the
 * result first in others, sometimes a "last time out" recap), so this reads the heading wording.
 * When the agent adds a topic per section, use that instead and delete the heading rules.
 */
export interface SectionPlan {
  /** First section about the result, or null if there is none. */
  result: number | null;
  /** First section about goals, or null if there is none. */
  goals: number | null;
}

const GOALS = /\bgoals?\b|both (teams|sides|clubs)|both ends|\bbtts\b|scor(e|ing)|over \d|under \d|clean sheet|find the net|\bnet\b/i;
const RECAP = /\bhow did\b|\bwhat did\b|last time|\bget on\b|happened when|last (match|meeting|game)/i;

export function planSections(headings: string[]): SectionPlan {
  let result: number | null = null, goals: number | null = null;
  headings.forEach((h, i) => {
    if (RECAP.test(h)) return;                         // "last time out" recaps carry neither
    if (GOALS.test(h)) { if (goals === null) goals = i; }
    else if (result === null) result = i;
  });
  return { result, goals };
}
