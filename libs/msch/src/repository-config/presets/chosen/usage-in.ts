import { Option, Record as Rec, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { UsageOptions } from "./usage-options.ts";

const decodeUsage = Schema.decodeUnknownOption(UsageOptions);

export const usageIn = ({ presets = {} }: UserConfig): Option.Option<typeof UsageOptions.Type> =>
  pipe(Rec.get<string, unknown>(presets, "usage-report"), Option.flatMap(decodeUsage));
