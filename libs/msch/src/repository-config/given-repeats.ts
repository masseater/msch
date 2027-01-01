import { repeatsOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { addsNothing, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { Repeat } from "#/config-weakenings/index.ts";

import { SOURCE_KEYS } from "./given-config.ts";

type Settings = Parameters<typeof repeatsOf>[0];

/** @internal */
export const fallowRepeats = (derived: Settings, owns: Settings): readonly Repeat[] =>
  pipe(
    repeatsOf(derived, owns),
    Arr.map(({ path, value }): Repeat => ({ anchor: "fallow", path: `fallow.${path}`, value })),
  );

const repeatsIn =
  (base: UserConfig, given: UserConfig) =>
  (key: (typeof SOURCE_KEYS)[number]): readonly Repeat[] => {
    const built = sectionOf(base[key]);
    return pipe(
      Rec.toEntries(sectionOf(given[key])),
      Arr.filter(([name, source]) =>
        Option.exists(Rec.get(built, name), (found) => addsNothing(found, source)),
      ),
      Arr.map(([name, value]): Repeat => ({ anchor: name, path: `${key}["${name}"]`, value })),
    );
  };

/** @internal */
export const sourceRepeats = (base: UserConfig, given: UserConfig): readonly Repeat[] =>
  pipe(SOURCE_KEYS, Arr.flatMap(repeatsIn(base, given)));
