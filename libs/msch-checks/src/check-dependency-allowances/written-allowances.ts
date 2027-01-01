import { DEPENDENCY_SECTION, RUNTIME_SECTIONS } from "@r_masseater/glossary";
import {
  nestedValues,
  propertyValue,
  settingsIn,
  stringsIn,
  workspaceConfigOf,
} from "@r_masseater/msch-workspace/workspace";
import type { namesIn } from "@r_masseater/pnpm-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { dependencySet } from "#/build-workspace-settings/index.ts";

type DependencySection = Parameters<typeof namesIn>[1][number];

/** @hime5 msch.written-allowances.msch-key */
const MSCH_KEY = "msch";

/** @hime5 msch.written-allowances.fields */
const FIELDS: Readonly<Record<string, readonly DependencySection[]>> = {
  devDependencies: [DEPENDENCY_SECTION.devDependencies],
  dependencies: RUNTIME_SECTIONS,
};

/** @hime5 msch.written-allowances.written-allowance */
export interface WrittenAllowance {
  readonly file: string;
  readonly source: string;
  readonly directory: string;
  readonly reason: string;
  readonly name: string;
  readonly globs: readonly string[];
  readonly fields: readonly DependencySection[];
  readonly start: number;
}

type NamedGlobs = Pick<WrittenAllowance, "name" | "globs" | "start">;

const written =
  (key: string, globsOf: (text: string) => readonly string[]) =>
  (allowance: unknown): readonly NamedGlobs[] =>
    pipe(
      Option.toArray(propertyValue(key)(allowance)),
      Arr.flatMap(stringsIn),
      Arr.map(({ text, start }) => ({ name: text, globs: globsOf(text), start })),
    );

const writtenSets = written("use", dependencySet);

const writtenNames = written("dependencies", (name) => [name]);

const namedIn = (allowance: unknown): readonly NamedGlobs[] => [
  ...writtenSets(allowance),
  ...writtenNames(allowance),
];

type ConfigPlace = Pick<WrittenAllowance, "file" | "source" | "directory" | "fields">;

const allowancesIn =
  ({ file, source, directory, fields }: ConfigPlace) =>
  (record: unknown): readonly WrittenAllowance[] =>
    pipe(
      settingsIn(record),
      Arr.flatMap(({ name: reason, value }) =>
        pipe(
          namedIn(value),
          Arr.map(({ name, globs, start }): WrittenAllowance => ({
            file,
            source,
            directory,
            fields,
            reason,
            name,
            globs,
            start,
          })),
        ),
      ),
    );

/** @internal */
export const writtenAllowances = Effect.fn(function* writtenAllowances(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    Option.toArray(config),
    Arr.flatMap(({ file, source, program }) =>
      pipe(
        Rec.toEntries(FIELDS),
        Arr.flatMap(([key, fields]) =>
          pipe(
            nestedValues([MSCH_KEY, key])(program),
            Arr.flatMap(allowancesIn({ file, source, directory, fields })),
          ),
        ),
      ),
    ),
  );
});
