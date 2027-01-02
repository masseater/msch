import { pathToFileURL } from "node:url";

import { definePreset } from "@r_masseater/vpa-presets";
import { Effect, Option, Record as Rec, Schema, pipe } from "effect";

import type { RepositoryFacts } from "./repository-facts.ts";

type PloverPresets = Readonly<Record<`local/${string}`, ReturnType<typeof definePreset>>>;

/** @hime5 msch.repository-presets.plover-name */
const PLOVER = "plover";

/** @hime5 msch.repository-presets.plover-rules */
const Rules = Schema.Record(Schema.String, Schema.Unknown);

const decodePlugin = Schema.decodeUnknownEffect(
  Schema.Struct({ default: Schema.Struct({ rules: Rules }) }),
);

const presetOf = Effect.fn(function* presetOf(plugin: string) {
  const loaded = yield* Effect.promise((): Promise<unknown> => import(pathToFileURL(plugin).href));
  const { default: found } = yield* decodePlugin(loaded);
  return definePreset({
    reason: "plover のアプリのソースは、ビルドが止める書き方を lint の時点で止める",
    parts: {
      lint: {
        jsPlugins: [{ name: PLOVER, specifier: plugin }],
        rules: pipe(
          found.rules,
          Rec.mapEntries((_rule, name) => [`${PLOVER}/${name}`, "error"] as const),
        ),
      },
    },
  });
});

/** @internal */
export const ploverSources = Effect.fn(function* ploverSources(
  workspace: RepositoryFacts["workspace"],
) {
  const plugin = pipe(
    workspace,
    Option.flatMap(({ ploverPlugin }) => ploverPlugin),
  );
  if (Option.isNone(plugin)) {
    const none: PloverPresets = {};
    return none;
  }
  const presets: PloverPresets = { "local/plover-sources": yield* presetOf(plugin.value) };
  return presets;
});
