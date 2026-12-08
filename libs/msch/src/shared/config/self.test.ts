import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import manifest from "#package.json" with { type: "json" };

import { RENOVATE_PRESET_SETTINGS } from "./self.ts";

/**
 * npm scope of the owner's packages that the Renovate group must cover.
 * @hime5 msch.test.self.scope
 */
const SCOPE = "@r_masseater/";

/**
 * Renovate group that updates msch together with its sibling packages.
 * @hime5 msch.test.self.group
 */
const GROUP = "msch";

/** Optional list of package names in a Renovate rule. */
const Names = Schema.String.pipe(Schema.Array, Schema.optionalKey);

/** Fields of a Renovate package rule that the test reads. */
const Rule = Schema.Struct({
  groupName: Schema.optionalKey(Schema.String),
  matchPackageNames: Names,
});

/** Renovate preset settings reduced to their package rules. */
const Preset = Schema.Struct({ packageRules: Schema.Array(Rule) });

/** Picks the dependency names under the owner's npm scope. */
const scopedNames = (dependencies: Readonly<Record<string, string>>): readonly string[] =>
  pipe(Rec.keys(dependencies), Arr.filter(Str.startsWith(SCOPE)));

/** Sorts names alphabetically so lists compare regardless of order. */
const sorted = Arr.sortWith((name: string) => name, Order.String);

/**
 * Package names the msch Renovate group matches, read from the shipped preset.
 * @hime5 msch.test.self.group-names
 */
const groupNames = pipe(
  Schema.decodeUnknownOption(Preset)(RENOVATE_PRESET_SETTINGS),
  Option.flatMap(({ packageRules }) =>
    Arr.findFirst(packageRules, (rule) => rule.groupName === GROUP),
  ),
  Option.flatMap((rule) => Option.fromUndefinedOr(rule.matchPackageNames)),
  Option.getOrElse((): readonly string[] => []),
);

describe("the msch group of the Renovate preset", () => {
  it("lists msch and every package of its scope in its dependencies and peerDependencies", () => {
    const expected = Arr.dedupe([
      manifest.name,
      ...scopedNames(manifest.dependencies),
      ...scopedNames(manifest.peerDependencies),
    ]);

    expect(sorted(groupNames)).toStrictEqual(sorted(expected));
  });
});
