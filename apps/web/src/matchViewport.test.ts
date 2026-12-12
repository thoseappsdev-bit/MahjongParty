import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("match viewport layout", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

  it("keeps the board and timed actions inside a single dynamic viewport", () => {
    expect(css).toContain(".app-shell-match {");
    expect(css).toContain("height: 100dvh;");
    expect(css).toContain("grid-template-rows: minmax(0, 1fr);");
    expect(css).toContain(".app-shell-match .match-screen {");
    expect(css).toContain("grid-template-rows: auto minmax(280px, 1fr) auto auto;");
    expect(css).toContain(".tutorial-card {");
    expect(css).toContain("position: absolute;");
    expect(css).toContain(".action-bar {");
    expect(css).toContain("position: sticky;");
    expect(css).toContain("bottom: 0;");
  });
  it("has a compact embedded match layout for Telegram desktop windows", () => {
    expect(css).toContain("@media (max-width: 480px) and (max-height: 760px)");
    expect(css).toContain("grid-template-rows: auto minmax(255px, 1fr) auto;");
    expect(css).toContain("font-size: clamp(1.28rem, 5.5vw, 1.55rem);");
    expect(css).toContain("--compact-action-height: 124px;");
  });

  it("has a short wide embedded layout for Discord desktop windows", () => {
    expect(css).toContain("@media (min-width: 900px) and (max-height: 980px)");
    expect(css).toContain("grid-template-rows: auto minmax(420px, 1fr) auto;");
    expect(css).toContain("--embedded-action-height: 54px;");
    expect(css).toContain("width: min(100%, calc((100svh - 170px - env(safe-area-inset-bottom)) * 16 / 9));");
    expect(css).toContain("height: auto;");
    expect(css).toContain("min-height: 100dvh;");
    expect(css).toContain("overflow-y: auto;");
    expect(css).toContain("min-height: max(980px, calc(100svh - 16px));");
  });
});
