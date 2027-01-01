import { settingsIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.removed-settings.msch-key */
const MSCH_KEY = "msch";

/** @hime5 msch.removed-settings.banned-dependency */
const BANNED_DEPENDENCY =
  "A package that the stack bans is not used: move the code to what the message of the dependencyRules task names and remove the package. A peer that one of our own packages asks for needs no setting.";

/** @hime5 msch.removed-settings.fixes */
const FIXES: Readonly<Record<string, string>> = {
  comments:
    "No comment is allowed beyond the forms msch names: move what a tool or a program reads from a comment into the config of the tool or into a data file, and delete the comment.",
  dependencies: BANNED_DEPENDENCY,
  devDependencies: BANNED_DEPENDENCY,
  fallow:
    "fallow finds a file through what names it: a static import, new URL(path, import.meta.url), import.meta.resolve, package.json bin and exports, or the config of the tool that loads it. Make one of them name the file or the dependency, and delete what nothing uses. Code of two workspaces that both need belongs in libs/.",
};

/** @internal */
export const removedSettingProblems = (config: ConfigFile): readonly Problem[] => {
  const problemAt = problemIn("removed-setting")(config);
  return pipe(
    config.objects,
    Arr.flatMap(({ settings }) => settings),
    Arr.filter(({ name }) => name === MSCH_KEY),
    Arr.flatMap(({ value }) => settingsIn(value)),
    Arr.flatMap(({ name, start }) =>
      pipe(
        Option.toArray(Rec.get(FIXES, name)),
        Arr.map((fix) =>
          problemAt(start, `msch reads no msch.${name}, and nothing turns this check off. ${fix}`),
        ),
      ),
    ),
  );
};
