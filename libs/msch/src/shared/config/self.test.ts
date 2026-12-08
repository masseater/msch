import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import manifest from "#package.json" with { type: "json" };

import { RENOVATE_PRESET_SETTINGS } from "./self.ts";

/** @hime5 msch.test.self.scope npm scope of the owner's packages that the Renovate group must cover. */
const SCOPE = "@r_masseater/";

/** @hime5 msch.test.self.group Renovate group that updates msch together with its sibling packages. */
const GROUP = "msch";

const Names = Schema.String.pipe(Schema.Array, Schema.optionalKey);

const Rule = Schema.Struct({
  groupName: Schema.optionalKey(Schema.String),
  matchPackageNames: Names,
});

const Preset = Schema.Struct({ packageRules: Schema.Array(Rule) });

const scopedNames = (dependencies: Readonly<Record<string, string>>): readonly string[] =>
  pipe(Rec.keys(dependencies), Arr.filter(Str.startsWith(SCOPE)));

const sorted = Arr.sortWith((name: string) => name, Order.String);

/** @hime5 msch.test.self.group-names Package names the msch Renovate group matches, read from the shipped preset. */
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
