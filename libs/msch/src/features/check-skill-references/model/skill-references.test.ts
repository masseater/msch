import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSkillReferences } from "./skill-references.ts";

/** Writes a skill file from frontmatter and body lines. */
const skillFile = (frontmatter: readonly string[], body: readonly string[]): string =>
  pipe(["---", ...frontmatter, "---", "", ...body, ""], Arr.join("\n"));

/** Writes a skill with a name and body. */
const skill = (name: string, body: readonly string[] = []): string =>
  skillFile([`name: ${name}`, "description: Use it."], [`# ${name}`, ...body]);

/** Writes the index skill of a plugin. */
const hub = (name: string, body: readonly string[]): string =>
  skillFile([`name: ${name}`, "description: Use it."], [`# ${name}`, ...body]);

/** Writes a skill only the owner can invoke. */
const owner = (name: string, body: readonly string[]): string =>
  skillFile(
    [`name: ${name}`, "description: Do it.", "disable-model-invocation: true"],
    [`# ${name}`, ...body],
  );

/**
 * Fixture plugin whose index skill names its two skills.
 * @hime5 msch.test.skill-references.base
 */
const BASE: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample" }\n',
  "plugins/sample/skills/sample/SKILL.md": hub("sample", ["Load `alpha-check` and `beta-check`."]),
  "plugins/sample/skills/alpha-check/SKILL.md": skill("alpha-check", ["Checks alpha."]),
  "plugins/sample/skills/beta-check/SKILL.md": skill("beta-check", ["Checks beta."]),
  "plugins/sample/skills/do-check/SKILL.md": owner("do-check", [
    "アルファを確かめる（`sample:alpha-check`）。",
  ]),
};

/** Runs the skill reference check on the fixture with extra files and lists the findings. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  extra: Readonly<Record<string, string>>,
) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ ...BASE, ...extra });
  const problems = yield* checkSkillReferences(root);
  return Arr.sort(
    pipe(
      problems,
      Arr.dedupeWith((left, right) => left.file === right.file),
      Arr.map(({ file }) => files.relative(root, file)),
    ),
    Str.Order,
  );
});

/**
 * Expects no finding for the base fixture.
 * @hime5 msch.test.skill-references.passes-the-base-layout
 */
const passesTheBaseLayout = Effect.gen(function* passesTheBaseLayout() {
  const found = yield* findingsFor({});

  expect(found).toStrictEqual([]);
});

/**
 * Expects a finding when one skill sends the reader to another.
 * @hime5 msch.test.skill-references.flags-a-skill-that-names-another
 */
const flagsASkillThatNamesAnother = Effect.gen(function* flagsASkillThatNamesAnother() {
  const found = yield* findingsFor({
    "plugins/sample/skills/alpha-check/usecases/run.md": "Then run beta-check.\n",
  });

  expect(found).toStrictEqual(["plugins/sample/skills/alpha-check/usecases/run.md"]);
});

/**
 * Expects a finding when the index names a skill that does not exist.
 * @hime5 msch.test.skill-references.flags-the-hub-naming-a-missing-skill
 */
const flagsTheHubNamingAMissingSkill = Effect.gen(function* flagsTheHubNamingAMissingSkill() {
  const found = yield* findingsFor({
    "plugins/sample/skills/sample/SKILL.md": hub("sample", ["Load `gone-check`."]),
  });

  expect(found).toStrictEqual(["plugins/sample/skills/sample/SKILL.md"]);
});

/**
 * Expects findings when an owner entry and the skill it opens disagree.
 * @hime5 msch.test.skill-references.flags-owner-entry-mismatch
 */
const flagsOwnerEntryMismatch = Effect.gen(function* flagsOwnerEntryMismatch() {
  const found = yield* findingsFor({
    "plugins/sample/skills/do-open/SKILL.md": skill("do-open", ["開く。"]),
    "plugins/sample/skills/quiet/SKILL.md": owner("quiet", ["開く（`sample:alpha-check`）。"]),
  });

  expect(found).toStrictEqual([
    "plugins/sample/skills/do-open/SKILL.md",
    "plugins/sample/skills/quiet/SKILL.md",
  ]);
});

/**
 * Expects findings when an owner entry holds steps instead of naming skills.
 * @hime5 msch.test.skill-references.flags-owner-entry-that-is-a-procedure
 */
const flagsOwnerEntryThatIsAProcedure = Effect.gen(function* flagsOwnerEntryThatIsAProcedure() {
  const found = yield* findingsFor({
    "plugins/sample/skills/do-list/SKILL.md": owner("do-list", [
      "- 一つ目（`sample:alpha-check`）",
      "- gh で開く",
    ]),
    "plugins/sample/skills/do-lost/SKILL.md": owner("do-lost", [
      "消えたものを呼ぶ（`sample:gone`）。",
    ]),
    "plugins/sample/skills/do-chain/SKILL.md": owner("do-chain", [
      "入口を呼ぶ（`sample:do-check`）。",
    ]),
  });

  expect(found).toStrictEqual([
    "plugins/sample/skills/do-chain/SKILL.md",
    "plugins/sample/skills/do-list/SKILL.md",
    "plugins/sample/skills/do-lost/SKILL.md",
  ]);
});

/**
 * Links into another skill's use case or SKILL.md are reported in the document that writes them.
 * @hime5 msch.test.skill-references.flags-a-link-into-another-skill
 */
const flagsALinkIntoAnotherSkill = Effect.gen(function* flagsALinkIntoAnotherSkill() {
  const found = yield* findingsFor({
    "plugins/sample/skills/alpha-check/usecases/run.md":
      "Read [beta](../../beta-check/usecases/run.md).\n",
    "plugins/sample/skills/sample/usecases/route.md":
      "Read [alpha](../../alpha-check/SKILL.md#top).\n",
  });

  expect(found).toStrictEqual([
    "plugins/sample/skills/alpha-check/usecases/run.md",
    "plugins/sample/skills/sample/usecases/route.md",
  ]);
});

/**
 * Links to the skill's own files, to URLs and outside every skill are not reported.
 * @hime5 msch.test.skill-references.passes-links-that-stay-inside
 */
const passesLinksThatStayInside = Effect.gen(function* passesLinksThatStayInside() {
  const found = yield* findingsFor({
    "plugins/sample/skills/alpha-check/usecases/run.md": Arr.join(
      [
        "Read [own](../references/own.md), [site](https://example.com/a.md),",
        "[source](github:owner/repo/file.ts) and [plugin](../../../README.md).",
        "",
      ],
      "\n",
    ),
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("skills name each other only through the hub", (it) => {
  it.effect("passes the base layout", () => passesTheBaseLayout);

  it.effect("flags a skill that names another skill", () => flagsASkillThatNamesAnother);

  it.effect("flags a hub that names a missing skill", () => flagsTheHubNamingAMissingSkill);

  it.effect(
    "flags a mismatch between the do- prefix and owner-only",
    () => flagsOwnerEntryMismatch,
  );

  it.effect("flags an owner entry that is a procedure", () => flagsOwnerEntryThatIsAProcedure);

  it.effect("flags a link into another skill", () => flagsALinkIntoAnotherSkill);

  it.effect("passes links that stay inside the skill", () => passesLinksThatStayInside);
});
