import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { indexSkillIn } from "./index-skill.ts";

const INDEX = ["metadata:", "  role: index"];

const skill = (name: string, extra: readonly string[]): string =>
  Arr.join(
    ["---", `name: ${name}`, "description: Use it.", ...extra, "---", "", `# ${name}`, ""],
    "\n",
  );

const namesMarkedSkill = Effect.gen(function* namesMarkedSkill() {
  const root = yield* directoryWith({
    ".agents/skills/alpha-check/SKILL.md": skill("alpha-check", []),
    ".agents/skills/house-style/SKILL.md": skill("house-style", INDEX),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.some("house-style"));
});

const namesPluginSkill = Effect.gen(function* namesPluginSkill() {
  const root = yield* directoryWith({
    "plugins/sample/skills/house-style/SKILL.md": skill("house-style", INDEX),
  });
  const found = yield* indexSkillIn(root);

  expect(found).toStrictEqual(Option.some("house-style"));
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
    "names the skill whose frontmatter says metadata.role is index",
    () => namesMarkedSkill,
  );

  it.effect("names a marked skill inside a plugin", () => namesPluginSkill);

  it.effect("names nothing when no skill is marked", () => namesNothing);
});
