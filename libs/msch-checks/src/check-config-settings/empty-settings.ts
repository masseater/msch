import { VP_SUBCOMMAND } from "@r_masseater/msch-vocabulary";
import {
  decodeObjectExpression,
  literalOf,
  settingsIn,
  unwrapped,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type ConfigSetting = ReturnType<typeof settingsIn>[number];

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.empty-settings.start */
const START = 0;

/** @hime5 msch.empty-settings.presets-key */
const PRESETS_KEY = "presets";

/** @hime5 msch.empty-settings.read-keys */
const READ_KEYS: readonly string[] = [PRESETS_KEY, "run"];

/** @hime5 msch.empty-settings.setting-path */
interface SettingPath {
  readonly path: readonly [string, ...string[]];
  readonly value: unknown;
  readonly start: number;
}

const isEmptyObject = (value: unknown): boolean =>
  Option.exists(decodeObjectExpression(unwrapped(value)), ({ properties }) =>
    Arr.isReadonlyArrayEmpty(properties),
  );

const isEmptyList = (value: unknown): boolean =>
  Option.exists(literalOf(value), (list) => Arr.isArray(list) && Arr.isReadonlyArrayEmpty(list));

const nestedSettings = ({ path, value }: SettingPath): readonly SettingPath[] =>
  pipe(
    settingsIn(value),
    Arr.map((setting): SettingPath => ({
      path: [...path, setting.name],
      value: setting.value,
      start: setting.start,
    })),
  );

const emptySettings = (setting: SettingPath): readonly SettingPath[] => {
  const [section] = setting.path;
  if (isEmptyObject(setting.value) || (section === PRESETS_KEY && isEmptyList(setting.value))) {
    return [setting];
  }
  if (!Arr.contains(READ_KEYS, section)) {
    return [];
  }
  return pipe(nestedSettings(setting), Arr.flatMap(emptySettings));
};

const isEmptySetting = ({ name, value }: ConfigSetting): boolean =>
  name !== VP_SUBCOMMAND.pack && isEmptyObject(value);

const addsNothing = ({ isRoot, isPrivate, objects }: ConfigFile): boolean =>
  !isRoot &&
  isPrivate &&
  Arr.isReadonlyArrayNonEmpty(objects) &&
  pipe(
    objects,
    Arr.every(({ isWhole, settings }) => isWhole && pipe(settings, Arr.every(isEmptySetting))),
  );

/** @internal */
export const emptySettingProblems = (config: ConfigFile): readonly Problem[] => {
  if (addsNothing(config)) {
    return [
      problemIn("empty-config")(config)(
        START,
        `${config.directory}/vite.config.ts holds no setting, and a workspace without this file is checked, tested and run the same way, so it only makes a reader look for what it changes. Delete the file.`,
      ),
    ];
  }
  const problemAt = problemIn("empty-setting")(config);
  return pipe(
    config.objects,
    Arr.flatMap(({ settings }) => settings),
    Arr.filter(({ name }) => name !== VP_SUBCOMMAND.pack),
    Arr.flatMap(({ name, value, start }) => emptySettings({ path: [name], value, start })),
    Arr.map(({ path, start }) =>
      problemAt(
        start,
        `${Arr.join(path, ".")} is empty, so it changes nothing that Vite+ or msch does without it. Remove the key, or write the setting it was meant to hold.`,
      ),
    ),
  );
};
