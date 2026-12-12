import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./CreateTable.tsx", import.meta.url), "utf8");

describe("CreateTable online room creation", () => {
  it("uses a room-create Turnstile token before creating an online room", () => {
    expect(source).toContain("TurnstileWidget");
    expect(source).toContain('action="room_create"');
    expect(source).toContain("turnstileToken");
    expect(source).toContain("onCreate(config, token)");
  });
});