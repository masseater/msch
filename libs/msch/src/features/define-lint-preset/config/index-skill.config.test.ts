import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Array as Arr, Option, Record as Rec } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { indexSkillIn } from "./index-skill.config.ts";

const skill = (name: string, extra: readonly string[]): string =>
  Arr.join("\n")([
    "---",
    `name: ${name}`,
    "description: Use it.",
    ...extra,
    "---",
    "",
    `# ${name}`,
    "",
  ]);

const rootWith = (skills: Readonly<Record<string, string>>): string => {
  const root = mkdtempSync(path.join(tmpdir(), "msch-index-"));
  for (const [directory, source] of Rec.toEntries(skills)) {
    mkdirSync(path.join(root, directory), { recursive: true });
    writeFileSync(path.join(root, directory, "SKILL.md"), source);
  }
  return root;
};

describe("indexSkillIn", () => {
  it("names the skill whose frontmatter says metadata.role is index", () => {
    const root = rootWith({
      ".agents/skills/alpha-check": skill("alpha-check", []),
      ".agents/skills/house-style": skill("house-style", ["metadata:", "  role: index"]),
    });
    expect(indexSkillIn(root)).toStrictEqual(Option.some("house-style"));
  });

  it("names nothing when no skill is marked", () => {
    const root = rootWith({ "plugins/sample/skills/alpha-check": skill("alpha-check", []) });
    expect(indexSkillIn(root)).toStrictEqual(Option.none());
  });
});
