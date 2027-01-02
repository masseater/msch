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
  "Nothing turns this check off. A package that the stack bans is not used: move the code to what the message of the dependencyRules task names and remove the package. A peer that one of our own packages asks for needs no setting.";

/** @hime5 msch.removed-settings.no-such-setting */
const NO_SUCH_SETTING = "Remove it.";

/** @hime5 msch.removed-settings.fixes */
const FIXES: Readonly<Record<string, string>> = {
  lint: 'Rules of this repository live in a preset of the root vite.config.ts: presets: { "local/<name>": definePreset({ reason, parts: { lint: { overrides } } }) }, with definePreset from @r_masseater/msch and files that start with the directory of the workspace.',
  oracles: "Write presets: { oracles: true } in the same file.",
  publish:
    'Write presets: { "published-library": { installSize } } in the same file, and "any-owner": true beside it for a package that works for any owner.',
  usage: 'Write presets: { "usage-report": { endpoint } } in the root vite.config.ts.',
  comments:
    "Nothing turns this check off. No comment is allowed beyond the forms msch names: move what a tool or a program reads from a comment into the config of the tool or into a data file, and delete the comment.",
  dependencies: BANNED_DEPENDENCY,
  devDependencies: BANNED_DEPENDENCY,
  fallow:
    "Nothing turns this check off. fallow finds a file through what names it: a static import, new URL(path, import.meta.url), import.meta.resolve, package.json bin and exports, or the config of the tool that loads it. Make one of them name the file or the dependency, and delete what nothing uses. Code of two workspaces that both need belongs in libs/.",
};

/** @internal */
export const removedSettingProblems = (config: ConfigFile): readonly Problem[] => {
  const problemAt = problemIn("removed-setting")(config);
  return pipe(
    config.objects,
    Arr.flatMap(({ settings }) => settings),
    Arr.filter(({ name }) => name === MSCH_KEY),
    Arr.flatMap(({ value }) => settingsIn(value)),
    Arr.map(({ name, start }) =>
      problemAt(
        start,
        `msch reads no msch.${name}. ${pipe(
          Rec.get(FIXES, name),
          Option.getOrElse(() => NO_SUCH_SETTING),
        )}`,
      ),
    ),
  );
};
