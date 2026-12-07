import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { indexSkillIn } from "./index-skill.ts";

const skill = (name: string, extra: readonly string[]): string =>
  Arr.join(
    ["---", `name: ${name}`, "description: Use it.", ...extra, "---", "", `# ${name}`, ""],
    "\n",
  );

const namesMarkedSkill = Effect.gen(function* namesMarkedSkill() {
  const root = yield* directoryWith({
    ".agents/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.none());
});

const namesPluginSkill = Effect.gen(function* namesPluginSkill() {
  const root = yield* directoryWith({
    "plugins/sample/skills/sample/SKILL.md": skill("sample", []),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.some("sample"));
});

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
