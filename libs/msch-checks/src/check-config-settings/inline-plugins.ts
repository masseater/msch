import { collectNodes } from "@r_masseater/msch-workspace/config-comments";
import {
  literalOf,
  propertyValue,
  settingsIn,
  unwrapped,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, Schema, pipe } from "effect";
import type { Plugin } from "vite-plus";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.inline-plugins.name-key */
const NAME_KEY = "name";

/** @hime5 msch.inline-plugins.handler-key */
const HANDLER_KEY = "handler";

/** @hime5 msch.inline-plugins.hooks */
const HOOKS: readonly string[] = [
  "applyToEnvironment",
  "augmentChunkHash",
  "buildApp",
  "buildEnd",
  "buildStart",
  "closeBundle",
  "closeWatcher",
  "config",
  "configEnvironment",
  "configResolved",
  "configurePreviewServer",
  "configureServer",
  "configureVitest",
  "generateBundle",
  "handleHotUpdate",
  "hotUpdate",
  "load",
  "moduleParsed",
  "outputOptions",
  "renderChunk",
  "renderError",
  "renderStart",
  "resolveDynamicImport",
  "resolveId",
  "transform",
  "transformIndexHtml",
  "watchChange",
  "writeBundle",
] satisfies readonly (keyof Plugin)[];

/** @hime5 msch.inline-plugins.function-types */
const FUNCTION_TYPES: readonly unknown[] = ["ArrowFunctionExpression", "FunctionExpression"];

const isObject = Schema.is(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    start: Schema.Finite,
  }),
);

const isFunction = (node: unknown): boolean => {
  const value = unwrapped(node);
  return Predicate.isReadonlyObject(value) && Arr.contains(FUNCTION_TYPES, value["type"]);
};

const isHook = (value: unknown): boolean =>
  isFunction(value) || Option.exists(propertyValue(HANDLER_KEY)(value), isFunction);

const hooksOf = (plugin: unknown): readonly string[] =>
  pipe(
    settingsIn(plugin),
    Arr.filter(({ name, value }) => Arr.contains(HOOKS, name) && isHook(value)),
    Arr.map(({ name }) => name),
  );

/** @internal */
export const inlinePluginProblems = (config: ConfigFile): readonly Problem[] => {
  const problemAt = problemIn("inline-plugin")(config);
  return pipe(
    collectNodes(isObject)(config.program),
    Arr.flatMap((node) =>
      pipe(
        propertyValue(NAME_KEY)(node),
        Option.flatMap(literalOf),
        Option.filter(Predicate.isString),
        Option.map((name) => ({ name, start: node.start, hooks: hooksOf(node) })),
        Option.toArray,
      ),
    ),
    Arr.filter(({ hooks }) => Arr.isReadonlyArrayNonEmpty(hooks)),
    Arr.map(({ name, start, hooks }) =>
      problemAt(
        start,
        `The plugin ${name} is written in vite.config.ts with its ${Arr.join(hooks, ", ")}. A config holds settings, and no test runs the code of a hook that stands here. Move the plugin to a module of a workspace with a test of its own, and import it here.`,
      ),
    ),
  );
};
