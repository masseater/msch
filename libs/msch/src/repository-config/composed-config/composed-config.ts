import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { composeWith } from "@r_masseater/vpa-presets";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { CATALOG, SWITCHED_ON } from "#/repository-config/presets/index.ts";

import { composablePart, withOwnLayers } from "./own-layers.ts";
import { ownSections } from "./own-sections.ts";
import { fallowRefusals, lintRefusals, runRefusals, treelintRefusals } from "./refusals.ts";
import { ploverSources, presetsFor } from "./repository-presets/index.ts";
import type { RepositoryFacts } from "./repository-presets/index.ts";

type Source = Parameters<ReturnType<typeof composeWith>>[0][number];

const taggedError = Schema.TaggedError;

/** @internal */
export class SettingsRefused extends taggedError<
  SettingsRefused,
  { readonly brand: unique symbol }
>()("SettingsRefused", { message: Schema.String }) {}

/** @hime5 msch.composed-config.request */
export interface ConfigRequest extends RepositoryFacts {
  readonly given: UserConfig;
  readonly keys: Option.Option<readonly string[]>;
}

const oracleSources = ({ workspace }: RepositoryFacts): readonly Source[] =>
  pipe(
    workspace,
    Option.map(({ lint }) => lint.oracles),
    Option.getOrElse((): readonly string[] => []),
    Arr.map((directory) => ({
      name: `${directory}/${VITE_CONFIG_FILE}`,
      directory,
      config: { presets: { oracles: true } },
    })),
  );

const composing = composeWith(CATALOG);

const isComposed = ({ keys }: Pick<ConfigRequest, "keys">, key: string): boolean =>
  Option.match(keys, { onNone: () => true, onSome: Arr.contains(key) });

const refusing = (refusals: readonly string[]): Effect.Effect<void, SettingsRefused> => {
  if (Arr.isReadonlyArrayNonEmpty(refusals)) {
    return Effect.fail(SettingsRefused.make({ message: Arr.join(refusals, "\n\n") }));
  }
  return Effect.void;
};

const manifestsOf = ({ workspace }: Pick<ConfigRequest, "workspace">): readonly string[] =>
  pipe(
    workspace,
    Option.map(({ members, plugins }) => [...members, ...plugins]),
    Option.getOrElse((): readonly string[] => []),
    Arr.map((directory) => `${directory}/${PACKAGE_JSON_FILE}`),
    Arr.prepend(PACKAGE_JSON_FILE),
  );

const refuseExclusions = Effect.fn(function* refuseExclusions(
  request: Pick<ConfigRequest, "given" | "keys" | "workspace">,
) {
  if (isComposed(request, "fallow")) {
    const own = yield* ownSections(request.given, "fallow");
    yield* refusing(fallowRefusals(own));
  }
  if (isComposed(request, "treelint")) {
    const own = yield* ownSections(request.given, "treelint");
    yield* refusing(treelintRefusals(own, manifestsOf(request)));
  }
});

const refuseLoosened = Effect.fn(function* refuseLoosened(config: UserConfig, given: UserConfig) {
  if ("lint" in config) {
    const own = yield* ownSections(given, "lint");
    yield* refusing(lintRefusals(config, own));
  }
  yield* refusing(runRefusals(config));
});

/** @internal */
export const composedConfig = Effect.fn(function* composedConfig({
  given,
  keys,
  ...facts
}: ConfigRequest) {
  yield* refuseExclusions({ given, keys, workspace: facts.workspace });
  const plover = yield* pipe(
    facts.workspace,
    Option.filter(() => isComposed({ keys }, "lint")),
    ploverSources,
  );
  const composed = yield* composing(
    [
      {
        name: SELF_NAME,
        isDistributor: true,
        config: { presets: { ...SWITCHED_ON, ...presetsFor(facts), ...plover } },
      },
      ...oracleSources(facts),
      { name: VITE_CONFIG_FILE, config: composablePart(given) },
    ],
    keys,
  );
  yield* refuseLoosened(composed, given);
  return withOwnLayers(composed, given);
});
