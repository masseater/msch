import { refusalsOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { addsNothing, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { Repeat, Weakening } from "#/config-weakenings/index.ts";

import { SOURCE_KEYS } from "./given-config.ts";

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

/** @hime5 msch.given-findings.anchor */
const ANCHOR = "fallow";

/** @internal */
export const fallowRefusals = (given: Parameters<typeof refusalsOf>[0]): readonly Weakening[] =>
  pipe(
    refusalsOf(given),
    Arr.map(({ path, fix }): Weakening => ({
      anchor: ANCHOR,
      message: `fallow.${path} changes what fallow checks. Nothing in a repository leaves code out of that check. ${fix}`,
    })),
  );
