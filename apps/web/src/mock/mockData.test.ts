import { describe, expect, it } from "vitest";
import { dailyRewards, wallet } from "./mockData";

describe("mock data", () => {
  it("starts guests with an empty prototype wallet", () => {
    expect(wallet).toEqual({ coins: 0, gems: 0 });
  });

  it("mirrors the backend day-one daily reward amount", () => {
    expect(dailyRewards[0].rewardCoins).toBe(800);
  });
});