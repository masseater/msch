import { outputOf } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.installed-plugins.listed-plugins */
const ListedPlugins = Schema.Struct({
  id: Schema.String,
  enabled: Schema.Boolean,
  installPath: Schema.optionalKey(Schema.String),
}).pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 msch.installed-plugins.marketplace-separator */
const MARKETPLACE_SEPARATOR = "@";

/**
 * @hime5 msch.installed-plugins.installed-plugin
 * @internal
 */
export interface InstalledPlugin {
  readonly name: string;
  readonly directory: string;
}

/** @internal */
export const enabledPlugins = (listed: typeof ListedPlugins.Type): readonly InstalledPlugin[] =>
  pipe(
    listed,
    Arr.filter(({ enabled }) => enabled),
    Arr.flatMap(({ id, installPath }) =>
      pipe(
        Option.fromUndefinedOr(installPath),
        Option.map((directory) => ({
          name: Arr.headNonEmpty(Str.split(id, MARKETPLACE_SEPARATOR)),
          directory,
        })),
        Option.toArray,
      ),
    ),
  );

/** @internal */
export const installedPlugins = Effect.fn(function* installedPlugins(root: string) {
  const text = yield* outputOf({
    command: "claude",
    args: ["plugin", "list", "--json"],
    cwd: root,
  });
  const listed = yield* Schema.decodeEffect(ListedPlugins)(text);
  return enabledPlugins(listed);
});
