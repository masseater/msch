import { createRequire } from "node:module";

import { JSON_EXTENSION } from "@r_masseater/glossary";
import { literalOf } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { scriptOf } from "#/literal-strings/index.ts";

import { firstObject } from "./tsconfig-paths.ts";

/** @hime5 msch.tsconfig-extends.relative-prefix */
const RELATIVE = ".";

/** @hime5 msch.tsconfig-extends.compiler-options */
const CompilerOptions = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 msch.tsconfig-extends.bases */
const Bases = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

/** @hime5 msch.tsconfig-extends.tsconfig */
const TsconfigJson = Schema.Struct({
  extends: Schema.optionalKey(Bases),
  compilerOptions: Schema.optionalKey(CompilerOptions),
});

type Tsconfig = typeof TsconfigJson.Type;

/** @hime5 msch.tsconfig-extends.options */
type Options = Readonly<Record<string, unknown>>;

/** @hime5 msch.tsconfig-extends.inherited */
interface Inherited {
  readonly names: readonly string[];
  readonly options: Options;
}

/** @hime5 msch.tsconfig-extends.nothing */
const NOTHING: Inherited = { names: [], options: {} };

const decodeTsconfig = Schema.decodeUnknownOption(TsconfigJson);

/** @internal */
export const readTsconfig = Effect.fn(function* readTsconfig(path: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(path);
  if (Option.isNone(text)) {
    return Option.none();
  }
  const script = yield* scriptOf(path, text.value);
  return pipe(
    script,
    Option.flatMap(({ program }) => firstObject(program)),
    Option.flatMap(literalOf),
    Option.flatMap(decodeTsconfig),
  );
});

/** @internal */
export const basesOf = (config: Tsconfig): readonly string[] =>
  pipe(Option.fromUndefinedOr(config.extends), Option.toArray, Arr.flatMap(Arr.ensure));

const withExtension = (path: string): string => {
  if (Str.endsWith(JSON_EXTENSION)(path)) {
    return path;
  }
  return `${path}${JSON_EXTENSION}`;
};

const withBase = (inherited: Inherited, added: Inherited): Inherited => ({
  names: [...inherited.names, ...added.names],
  options: { ...inherited.options, ...added.options },
});

const installedPath = (path: string, extended: string): Option.Option<string> =>
  Option.liftThrowable(() => createRequire(path).resolve(extended))();

/** @internal */
export const localBaseOf = Effect.fn(function* localBaseOf(from: string, extended: string) {
  const files = yield* RepositoryFiles;
  return pipe(
    Option.liftPredicate(extended, Str.startsWith(RELATIVE)),
    Option.map((relative) => files.resolve(files.dirname(from), withExtension(relative))),
  );
});

const parentOf = Effect.fn(function* parentOf(
  visited: Arr.NonEmptyReadonlyArray<string>,
  extended: string,
) {
  const from = Arr.lastNonEmpty(visited);
  const local = yield* localBaseOf(from, extended);
  const path = pipe(
    local,
    Option.orElse(() => installedPath(from, extended)),
    Option.filter((found) => !Arr.contains(visited, found)),
  );
  if (Option.isNone(path)) {
    return Option.none();
  }
  const config = yield* readTsconfig(path.value);
  return config.pipe(Option.map((found) => ({ path: path.value, config: found })));
});

/** @internal */
export const inheritedFrom = (
  path: string,
  config: Tsconfig,
  seen: readonly string[] = [],
): Effect.Effect<Inherited, never, RepositoryFiles> => {
  const visited = Arr.append(seen, path);
  const inheritedThrough = Effect.fn(function* inheritedThrough(extended: string) {
    const named: Inherited = { names: [extended], options: {} };
    const parent = yield* parentOf(visited, extended);
    if (Option.isNone(parent)) {
      return named;
    }
    const { compilerOptions: options = {} } = parent.value.config;
    const above = yield* inheritedFrom(parent.value.path, parent.value.config, visited);
    return Arr.reduce([above, { names: [], options }], named, withBase);
  });
  return Effect.forEach(basesOf(config), (extended) => inheritedThrough(extended), {
    concurrency: 1,
  }).pipe(Effect.map((found) => Arr.reduce(found, NOTHING, withBase)));
};
