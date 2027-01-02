import { LINTER_KEYS } from "@r_masseater/msch-vocabulary";
import type { settingsIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, String as Str, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";
import { presetSettings } from "./preset-settings.ts";

type ConfigSetting = ReturnType<typeof settingsIn>[number];

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.misplaced-settings.root-keys */
const ROOT_KEYS: readonly string[] = [
  ...LINTER_KEYS,
  "attw",
  "bannedFiles",
  "commitlint",
  "dependencies",
  "dependencyRules",
  "fallow",
  "gitHooks",
  "skills",
  "textlint",
];

/** @hime5 msch.misplaced-settings.root-presets */
const ROOT_PRESETS: readonly string[] = ["usage-report"];

/** @hime5 msch.misplaced-settings.workspace-presets */
const WORKSPACE_PRESETS: readonly string[] = ["any-owner", "oracles", "published-library"];

/** @hime5 msch.misplaced-settings.own-preset-prefix */
const OWN_PRESET = "local/";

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

const isOwnPreset = ({ name }: ConfigSetting): boolean => Str.startsWith(OWN_PRESET)(name);

const inRoot = (config: ConfigFile): readonly Problem[] => {
  const presets = presetSettings(config);
  const misplaced = pipe(presets, Arr.filter(named(WORKSPACE_PRESETS)));
  const standing = pipe(
    presets,
    Arr.filter(
      (setting) =>
        !isOwnPreset(setting) && !named([...ROOT_PRESETS, ...WORKSPACE_PRESETS])(setting),
    ),
  );
  return [
    ...problemsOf(
      config,
      misplaced,
      (name) =>
        `The preset ${name} is read only from the vite.config.ts of a workspace, so it does nothing in the root one. Move it to the workspace it is about, or remove it.`,
    ),
    ...problemsOf(
      config,
      standing,
      (name) =>
        `msch turns on every preset that holds in a repository, so the root vite.config.ts does not name ${name}. Remove it. A preset of this repository's own is named ${OWN_PRESET}<name>.`,
    ),
  ];
};

const inWorkspace = (
  config: ConfigFile,
  settings: readonly ConfigSetting[],
): readonly Problem[] => {
  const message = (name: string): string =>
    `${name} is read only from the root vite.config.ts, so it does nothing in ${config.directory}. Move it to the root vite.config.ts, or remove it.`;
  const misplaced = pipe(settings, Arr.filter(named(ROOT_KEYS)));
  const presets = pipe(
    presetSettings(config),
    Arr.filter((setting) => !named(WORKSPACE_PRESETS)(setting)),
  );
  return [
    ...problemsOf(config, misplaced, message),
    ...problemsOf(config, presets, (name) => message(`The preset ${name}`)),
  ];
};

/** @internal */
export const misplacedSettingProblems = (config: ConfigFile): readonly Problem[] => {
  if (config.isRoot) {
    return inRoot(config);
  }
  return inWorkspace(
    config,
    pipe(
      config.objects,
      Arr.flatMap((object) => object.settings),
    ),
  );
};
