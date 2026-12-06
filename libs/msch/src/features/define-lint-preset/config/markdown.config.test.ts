import { matcher } from "@masseater.dev/path-kit";
import { describe, expect, it } from "vite-plus/test";

import { MARKDOWN_IGNORES } from "./markdown.config.ts";

describe("MARKDOWN_IGNORES", () => {
  it("leaves the hand-written root AGENTS.md to y8, so the root rules of mdlct run", () => {
    expect(matcher(MARKDOWN_IGNORES)("AGENTS.md")).toBe(false);
  });
});
