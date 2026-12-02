import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { modDirectories, pluginsIn } from "#/entities/workspace/index.ts";
import type { Plugin } from "#/entities/workspace/index.ts";
import { NODE_MODULES, RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { embeddedTypes } from "./embedded-types.ts";

const PACKAGE = "@anthropic-ai/claude-code";
const BINARY = "bin/claude.exe";
const TYPES_FILE = ".claude-plugin/types/claude-code/index.d.ts";
const CONCURRENCY = 4;

const stampOf = (version: string): string => `// Written by Claude Code ${version}.`;

const Manifest = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const decodeManifest = Schema.decodeUnknownOption(Manifest);

const modsIn = Effect.fn("modsIn")(function* modsIn(plugin: Plugin) {
  const directories = yield* modDirectories(plugin.directory);
  return pipe(
    Option.liftPredicate(plugin.directory, () => Arr.isReadonlyArrayNonEmpty(directories)),
    Option.toArray,
  );
});

const installedVersion = Effect.fn("installedVersion")(function* installedVersion(
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* files.readFile(files.join(directory, "package.json"));
  return pipe(
    manifest,
    Option.flatMap(decodeManifest),
    Option.map(({ version }) => version),
  );
});

const typesOf = Effect.fn("typesOf")(function* typesOf(directory: string, version: string) {
  const files = yield* RepositoryFiles;
  const binary = yield* files.readBytes(files.join(directory, BINARY));
  const types = yield* Option.match(binary, {
    onNone: () => Effect.succeed(Option.none<string>()),
    onSome: embeddedTypes,
  });
  return pipe(
    types,
    Option.map((text) => `${stampOf(version)}\n${text}`),
  );
});

const isStamped =
  (stamp: string) =>
  (text: string): boolean =>
    pipe(text, Str.startsWith(`${stamp}\n`));

const writeAll = Effect.fn("writeAll")(function* writeAll(
  plugins: readonly string[],
  directory: string,
  version: string,
) {
  const files = yield* RepositoryFiles;
  const targets = pipe(
    plugins,
    Arr.map((plugin) => files.join(plugin, TYPES_FILE)),
  );
  const written = yield* Effect.forEach(targets, files.readFile, { concurrency: CONCURRENCY });
  const stamped = isStamped(stampOf(version));
  if (pipe(written, Arr.every(Option.exists(stamped)))) {
    return;
  }
  const types = yield* typesOf(directory, version);
  const writeTo = (text: string): Effect.Effect<void> =>
    Effect.forEach(targets, (target) => files.writeFile(target, text), {
      concurrency: CONCURRENCY,
      discard: true,
    });
  yield* Option.match(types, { onNone: () => Effect.void, onSome: writeTo });
});

export const writeModTypes = Effect.fn("writeModTypes")(function* writeModTypes(root: string) {
  const files = yield* RepositoryFiles;
  const plugins = yield* pluginsIn(root);
  const found = yield* Effect.forEach(plugins, modsIn, { concurrency: CONCURRENCY });
  const mods = Arr.flatten(found);
  const directory = files.join(root, NODE_MODULES, PACKAGE);
  const version = yield* installedVersion(directory);
  if (Arr.isReadonlyArrayEmpty(mods) || Option.isNone(version)) {
    return;
  }
  yield* writeAll(mods, directory, version.value);
});
