import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./DailyRewards.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("DailyRewards layout", () => {
  it("uses unframed card headers instead of nesting reward chips inside panels", () => {
    expect(source).not.toContain("RewardChip");
    expect(source).toContain("DailyCardHeader");
    expect(source).toContain('className="daily-card-header"');
  });

  it("keeps desktop reward cards from overlapping or overflowing", () => {
    expect(styles).toMatch(/\.daily-actions\s*{[^}]*align-items:\s*stretch/s);
    expect(styles).toMatch(/\.daily-card\s*{[^}]*min-width:\s*0/s);
    expect(styles).toMatch(/\.daily-card-header\s*{/);
    expect(styles).toMatch(/\.daily-card-header\s+small\s*{[^}]*overflow-wrap:\s*anywhere/s);
    expect(styles).toMatch(/\.daily-card\s*>\s*\.mp-button\s*{[^}]*margin-top:\s*auto/s);
    expect(styles).toMatch(/\.odds-list\s+span\s*{[^}]*overflow-wrap:\s*anywhere/s);
  });

  it("shows a guest-save prompt after reward claims", () => {
    expect(source).toContain("showGuestSavePrompt");
    expect(source).toContain("daily.guestSaveTitle");
    expect(source).toContain("onSaveGuestRewards");
    expect(styles).toContain(".guest-save-panel");
  });

  it("blocks reward actions while auth is checking and renders auth guidance", () => {
    expect(source).toContain("authPending");
    expect(source).toContain("authWarning");
    expect(source).toContain("daily.authWarningTitle");
    expect(source).toContain("authPending || (turnstileSiteKey && !turnstileToken)");
  });

  it("requires and consumes one economy Turnstile token per reward mutation", () => {
    expect(source).toContain("TurnstileWidget");
    expect(source).toContain('action="economy_claim"');
    expect(source).toContain("turnstileToken");
    expect(source).toContain("consumeTurnstileToken");
    expect(source).toContain("await onRewardAd(token)");
    expect(source).toContain('disabled={bonusUsed || economyMutationBlocked || bonusState === "claiming"}');
  });
});
