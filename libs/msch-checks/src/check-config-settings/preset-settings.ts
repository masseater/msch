import { settingsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, pipe } from "effect";

import type { ConfigFile } from "./config-file.ts";

type ConfigSetting = ReturnType<typeof settingsIn>[number];

/** @hime5 msch.preset-settings.presets-key */
const PRESETS_KEY = "presets";

/** @internal */
export const presetSettings = ({
  objects,
}: Pick<ConfigFile, "objects">): readonly ConfigSetting[] =>
  pipe(
    objects,
    Arr.flatMap(({ settings }) => settings),
    Arr.filter(({ name }) => name === PRESETS_KEY),
    Arr.flatMap(({ value }) => settingsIn(value)),
  );
