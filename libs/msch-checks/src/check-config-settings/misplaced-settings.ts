import { settingsIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type ConfigSetting = ReturnType<typeof settingsIn>[number];

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.misplaced-settings.msch-key */
const MSCH_KEY = "msch";

/** @hime5 msch.misplaced-settings.root-keys */
const ROOT_KEYS: readonly string[] = [
  "attw",
  "commitlint",
  "dependencies",
  "dependencyRules",
  "fallow",
  "fu4",
  "gitHooks",
  "h56m",
  "hime5",
  "skills",
  "textlint",
  "wism",
  "y8",
];

/** @hime5 msch.misplaced-settings.root-msch-keys */
const ROOT_MSCH_KEYS: readonly string[] = ["comments", "usage", "workspaceGroups"];

/** @hime5 msch.misplaced-settings.workspace-msch-keys */
const WORKSPACE_MSCH_KEYS: readonly string[] = ["fallow", "lint", "oracles", "publish"];

const mschSettings = (settings: readonly ConfigSetting[]): readonly ConfigSetting[] =>
  pipe(
    settings,
    Arr.filter(({ name }) => name === MSCH_KEY),
    Arr.flatMap(({ value }) => settingsIn(value)),
  );

const problemsOf = (
  config: ConfigFile,
  settings: readonly ConfigSetting[],
  message: (name: string) => string,
): readonly Problem[] => {
  const problemAt = problemIn("misplaced-setting")(config);
  return pipe(
    settings,
    Arr.map(({ name, start }) => problemAt(start, message(name))),
  );
};

const named =
  (names: readonly string[]) =>
  ({ name }: ConfigSetting): boolean =>
    Arr.contains(names, name);

const inRoot = (config: ConfigFile, settings: readonly ConfigSetting[]): readonly Problem[] => {
  const misplaced = pipe(mschSettings(settings), Arr.filter(named(WORKSPACE_MSCH_KEYS)));
  return problemsOf(
    config,
    misplaced,
    (name) =>
      `msch.${name} is read only from the vite.config.ts of a workspace, so it does nothing in the root one. Move it to the workspace it is about, or remove it.`,
  );
};

const inWorkspace = (
  config: ConfigFile,
  settings: readonly ConfigSetting[],
): readonly Problem[] => {
  const message = (name: string): string =>
    `${name} is read only from the root vite.config.ts, so it does nothing in ${config.directory}. Move it to the root vite.config.ts, or remove it.`;
  const misplaced = pipe(settings, Arr.filter(named(ROOT_KEYS)));
  const misplacedMsch = pipe(mschSettings(settings), Arr.filter(named(ROOT_MSCH_KEYS)));
  return [
    ...problemsOf(config, misplaced, message),
    ...problemsOf(config, misplacedMsch, (name) => message(`${MSCH_KEY}.${name}`)),
  ];
};

/** @internal */
export const misplacedSettingProblems = (config: ConfigFile): readonly Problem[] => {
  const settings = pipe(
    config.objects,
    Arr.flatMap((object) => object.settings),
  );
  if (config.isRoot) {
    return inRoot(config, settings);
  }
  return inWorkspace(config, settings);
};
