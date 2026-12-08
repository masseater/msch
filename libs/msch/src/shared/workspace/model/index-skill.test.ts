import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { indexSkillIn } from "./index-skill.ts";

/** Writes the text of a SKILL.md with a name, a description and any extra frontmatter lines. */
const skill = (name: string, extra: readonly string[]): string =>
  Arr.join(
    ["---", `name: ${name}`, "description: Use it.", ...extra, "---", "", `# ${name}`, ""],
    "\n",
  );

/**
 * Checks that an installed skill under .agents names no entry skill, because only a plugin says
 * which skill is its entry.
 * @hime5 msch.test.index-skill.names-marked-skill
 */
const namesMarkedSkill = Effect.gen(function* namesMarkedSkill() {
  const root = yield* directoryWith({
    ".agents/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.none());
});

/**
 * Checks that the skill sharing its plugin's name is found as the entry skill.
 * @hime5 msch.test.index-skill.names-plugin-skill
 */
const namesPluginSkill = Effect.gen(function* namesPluginSkill() {
  const root = yield* directoryWith({
    "plugins/sample/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.some("sample"));
});

/**
 * Checks that no entry skill is found when no skill has its plugin's name.
 * @hime5 msch.test.index-skill.names-nothing
 */
const namesNothing = Effect.gen(function* namesNothing() {
  const root = yield* directoryWith({
    "plugins/sample/skills/alpha-check/SKILL.md": skill("alpha-check", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.none());
});

layer(fixtureLayer)("indexSkillIn", (it) => {
  it.effect(
    "names no installed skill, because only a plugin says which skill is its entry",
    () => namesMarkedSkill,
  );

  it.effect("names the skill that has its plugin's name", () => namesPluginSkill);

  it.effect("names nothing when no skill has its plugin's name", () => namesNothing);
});
