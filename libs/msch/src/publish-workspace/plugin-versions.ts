import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { PLUGIN_DEFINITION_FILE, loadPluginFiles } from "#/write-plugin-definition/index.ts";

import type { Edit } from "./crate-versions.ts";
import type { Raise } from "./release-changes.ts";

/** @hime5 msch.plugin-versions.root */
const ROOT = ".";

/** @hime5 msch.plugin-versions.separator */
const SEPARATOR = "/";

/** @hime5 msch.plugin-versions.concurrency */
const CONCURRENCY = 4;

const taggedError = Schema.TaggedError;

/** @internal */
export class PluginDefinitionUnloadable extends taggedError<
  PluginDefinitionUnloadable,
  { readonly brand: unique symbol }
>()("PluginDefinitionUnloadable", {
  file: Schema.String,
  reason: Schema.String,
}) {}

const pathIn = (directory: string, relative: string): string =>
  pipe(
    [directory, relative],
    Arr.filter((segment) => Str.isNonEmpty(segment) && segment !== ROOT),
    Arr.join(SEPARATOR),
  );

const descriptionOf = (text: string): Option.Option<string> =>
  pipe(
    decodePackageJson(text),
    Option.flatMap((manifest) => Option.fromUndefinedOr(manifest.description)),
    Option.filter(Str.isNonEmpty),
  );

const editsOf = Effect.fn("publish.pluginEditsOf")(function* editsOf(root: string, raise: Raise) {
  const files = yield* RepositoryFiles;
  const definitionPath = pathIn(raise.directory, PLUGIN_DEFINITION_FILE);
  const definition = files.resolve(root, definitionPath);
  const present = yield* files.exists(definition);
  if (!present) {
    return [];
  }
  const generated = yield* loadPluginFiles(definition, {
    name: raise.name,
    description: descriptionOf(raise.manifest.text),
    version: Option.some(raise.to),
  }).pipe(
    Effect.mapError((reason) => PluginDefinitionUnloadable.make({ file: definitionPath, reason })),
  );
  const changed = yield* Effect.forEach(
    generated,
    ({ path, text }) => {
      const target = pathIn(raise.directory, path);
      const edit: Edit = { path: target, text };
      return files
        .readFile(files.resolve(root, target))
        .pipe(
          Effect.map((written) =>
            Option.liftPredicate(edit, () => !Option.exists(written, (found) => found === text)),
          ),
        );
    },
    { concurrency: CONCURRENCY },
  );
  return Arr.getSomes(changed);
});

/** @internal */
export const pluginEdits = Effect.fn("publish.pluginEdits")(function* pluginEdits(
  raises: readonly Raise[],
  root: string = ROOT,
) {
  const nested = yield* Effect.forEach(raises, (raise) => editsOf(root, raise), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(nested);
});
