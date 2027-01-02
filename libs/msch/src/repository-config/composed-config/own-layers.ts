import { withGroups, withStableShards } from "@r_masseater/msch-checks/test-projects";
import { LINTER_KEYS } from "@r_masseater/msch-vocabulary";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Record as Rec, Struct, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { gitHooksOf } from "./git-hooks.ts";
import { sourcesPrepared } from "./text-sources.ts";

/** @hime5 msch.own-layers.composed-keys */
const COMPOSED = [
  "attw",
  "bannedFiles",
  "commitlint",
  "dependencies",
  "dependencyRules",
  "fallow",
  "fmt",
  "lint",
  "presets",
  "run",
  "skills",
  "staged",
  "test",
  "textlint",
] as const;

/** @hime5 msch.own-layers.unread-keys */
const UNREAD: readonly string[] = ["gitHooks", "msch"];

const isWritten = (value: unknown): boolean => !Rec.isEmptyReadonlyRecord(sectionOf(value));

const withoutIgnores = (given: UserConfig): UserConfig =>
  pipe(
    Option.fromUndefinedOr(given.lint),
    Option.map(Struct.omit(["ignorePatterns"])),
    Option.filter(isWritten),
    Option.match({
      onNone: () => Struct.omit(given, ["lint"]),
      onSome: (lint) => ({ ...given, lint }),
    }),
  );

/** @internal */
export const composablePart = (given: UserConfig): UserConfig =>
  Struct.pick(withoutIgnores(given), COMPOSED);

const layered = (built: UserConfig, given: UserConfig): UserConfig => {
  const own = sectionOf(Struct.pick(given, LINTER_KEYS));
  const layers = pipe(
    sectionOf(Struct.pick(built, LINTER_KEYS)),
    Rec.map((value, key) =>
      pipe(
        Rec.get(own, key),
        Option.map(sectionOf),
        Option.match({
          onNone: () => value,
          onSome: (section) => ({ ...section, extends: [value, ...listOf(section["extends"])] }),
        }),
      ),
    ),
  );
  return { ...built, ...layers };
};

const changed = <Key extends keyof UserConfig>(
  built: UserConfig,
  key: Key,
  change: (value: NonNullable<UserConfig[Key]>) => UserConfig[Key],
): UserConfig =>
  pipe(
    Option.fromNullishOr(built[key]),
    Option.match({
      onNone: (): UserConfig => ({}),
      onSome: (value): UserConfig => ({ [key]: change(value) }),
    }),
  );

const testPart = (built: UserConfig): UserConfig => {
  if ("test" in built) {
    return Struct.pick(withStableShards(withGroups(built)), ["test"]);
  }
  return {};
};

const untouched = (given: UserConfig): Readonly<Record<string, unknown>> =>
  pipe(
    sectionOf(given),
    Rec.filter((_value, key) => !Arr.contains([...LINTER_KEYS, ...COMPOSED, ...UNREAD], key)),
  );

const ownIgnores = ({ lint = {} }: UserConfig): readonly string[] => lint.ignorePatterns ?? [];

const tasksOf = ({ run = {} }: UserConfig): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> =>
  run.tasks ?? {};

/** @internal */
export const withOwnLayers = (built: UserConfig, given: UserConfig): UserConfig => ({
  ...untouched(given),
  ...built,
  ...layered(built, given),
  ...testPart(built),
  ...changed(built, "textlint", sourcesPrepared),
  ...changed(built, "lint", (lint) => ({
    ...lint,
    ignorePatterns: [...(lint.ignorePatterns ?? []), ...ownIgnores(given)],
  })),
  ...changed(built, "gitHooks", (hooks) => gitHooksOf(tasksOf(built), hooks, given.gitHooks ?? {})),
});
