import { describe, expect, it } from "vitest";
import { detectAuthLaunchSurface, supabaseAuthStorageKey } from "./authSurface";

describe("auth launch surface", () => {
  it("uses a web auth scope by default", () => {
    expect(detectAuthLaunchSurface({ search: "", hash: "" }, false)).toBe("web");
    expect(supabaseAuthStorageKey("web")).toBe("mahjong-party-auth:web");
  });

  it("uses a Discord auth scope for Discord Activity launch params", () => {
    expect(
      detectAuthLaunchSurface(
        { search: "?frame_id=1&instance_id=abc&platform=desktop", hash: "" },
        false,
      ),
    ).toBe("discord");
    expect(supabaseAuthStorageKey("discord")).toBe("mahjong-party-auth:discord");
  });

  it("uses a Telegram auth scope for Mini App globals or launch params", () => {
    expect(detectAuthLaunchSurface({ search: "", hash: "" }, true)).toBe("telegram");
    expect(detectAuthLaunchSurface({ search: "", hash: "#tgWebAppData=user" }, false)).toBe("telegram");
    expect(supabaseAuthStorageKey("telegram")).toBe("mahjong-party-auth:telegram");
  });

  it("keeps Discord separate when both Telegram globals and Discord params are present", () => {
    expect(
      detectAuthLaunchSurface(
        { search: "?frame_id=1&instance_id=abc&platform=desktop", hash: "#tgWebAppData=user" },
        true,
      ),
    ).toBe("discord");
  });
});