import { describe, expect, it } from "vitest";
import { modelProbability, parseLambdas } from "@/lib/modelMarkets";
import { MARKET_TYPE, type FeedSelection } from "@/lib/affiliateTypes";

const sel = (p: Partial<FeedSelection>): FeedSelection => ({
  id: "SBTS_2_1", name: "", odds: 2, probability: 0.5, suspended: false, outcomeType: null, side: null, hcp: null, ...p,
});
const probs = { home: 0.2, draw: 0.25, away: 0.55 };
const lambdas = { home: 1.0, away: 1.5 };

describe("parseLambdas", () => {
  it("accepts the common shapes and rejects junk", () => {
    expect(parseLambdas({ home: 1.2, away: 0.9 })).toEqual({ home: 1.2, away: 0.9 });
    expect(parseLambdas([1.2, 0.9])).toEqual({ home: 1.2, away: 0.9 });
    expect(parseLambdas({ lambdaHome: 1.2, lambdaAway: 0.9 })).toEqual({ home: 1.2, away: 0.9 });
    expect(parseLambdas({ home: -1, away: 1 })).toBeNull();
    expect(parseLambdas("1.2,0.9")).toBeNull();
    expect(parseLambdas(undefined)).toBeNull();
  });
});

describe("modelProbability", () => {
  it("result markets come from the frozen probs", () => {
    expect(modelProbability(MARKET_TYPE.FULL_TIME, sel({ side: "away" }), { probs, lambdas: null })).toBe(0.55);
    expect(modelProbability(MARKET_TYPE.DOUBLE_CHANCE, sel({ outcomeType: "X2" }), { probs, lambdas: null })).toBeCloseTo(0.8, 9);
    expect(modelProbability(MARKET_TYPE.DRAW_NO_BET, sel({ side: "home" }), { probs, lambdas: null })).toBeCloseTo(0.2 / 0.75, 9);
  });

  it("goal markets use Poisson goal rates", () => {
    const m = { probs, lambdas };
    // Total 2.5 goals: P(N <= 2) for lambda 2.5 = e^-2.5 (1 + 2.5 + 3.125) = 0.5438
    expect(modelProbability(MARKET_TYPE.TOTAL_GOALS, sel({ outcomeType: "UNDER", hcp: 2.5 }), m)).toBeCloseTo(0.5438, 4);
    expect(modelProbability(MARKET_TYPE.TOTAL_GOALS, sel({ outcomeType: "OVER", hcp: 2.5 }), m)).toBeCloseTo(0.4562, 4);
    // Clean sheet for the away side = home scores 0 = e^-1
    expect(modelProbability(MARKET_TYPE.HOME_TEAM_GOALS, sel({ outcomeType: "UNDER", hcp: 0.5 }), m)).toBeCloseTo(Math.exp(-1), 9);
    expect(modelProbability(MARKET_TYPE.BTTS, sel({ outcomeType: "YES" }), m)).toBeCloseTo((1 - Math.exp(-1)) * (1 - Math.exp(-1.5)), 9);
    expect(modelProbability(MARKET_TYPE.CORRECT_SCORE, sel({ name: "1 - 1" }), m)).toBeCloseTo(Math.exp(-1) * 1.5 * Math.exp(-1.5), 9);
  });

  it("no figure where the model has nothing to say", () => {
    expect(modelProbability(MARKET_TYPE.TOTAL_GOALS, sel({ outcomeType: "OVER", hcp: 2.5 }), { probs, lambdas: null })).toBeNull();
    expect(modelProbability(MARKET_TYPE.TOTAL_GOALS, sel({ outcomeType: "OVER", hcp: 2 }), { probs, lambdas })).toBeNull(); // whole line
    expect(modelProbability(MARKET_TYPE.TOTAL_CORNERS, sel({ outcomeType: "OVER", hcp: 9.5 }), { probs, lambdas })).toBeNull();
    expect(modelProbability(MARKET_TYPE.CORRECT_SCORE, sel({ name: "Any other home win" }), { probs, lambdas })).toBeNull();
    expect(modelProbability(MARKET_TYPE.FULL_TIME, sel({ side: "home" }), { probs: null, lambdas })).toBeNull();
  });
});
