import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { indexSkillIn } from "./index-skill.ts";

const skill = (name: string, extra: readonly string[]): string =>
  Arr.join(
    ["---", `name: ${name}`, "description: Use it.", ...extra, "---", "", `# ${name}`, ""],
    "\n",
  );

/** @hime5 msch.test.index-skill.names-marked-skill Checks that an installed skill under .agents names no entry skill, because only a plugin says which skill is its entry. */
const namesMarkedSkill = Effect.gen(function* namesMarkedSkill() {
  const root = yield* directoryWith({
    ".agents/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.none());
});

/** @hime5 msch.test.index-skill.names-plugin-skill Checks that the skill sharing its plugin's name is found as the entry skill. */
const namesPluginSkill = Effect.gen(function* namesPluginSkill() {
  const root = yield* directoryWith({
    "plugins/sample/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.some("sample"));
});

/** @hime5 msch.test.index-skill.names-nothing Checks that no entry skill is found when no skill has its plugin's name. */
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
