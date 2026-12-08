import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import { parse } from "vite-plus";

import { literalOf, nestedValues } from "./config-literal.ts";

/**
 * A setting may be written once; more than this is ambiguous.
 * @hime5 msch.workspace-config-source.single
 */
const SINGLE = 1;

/**
 * Config file a workspace writes its msch settings in.
 * @hime5 msch.workspace-config-source.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/** Base for errors that name the settings file they are about. */
const taggedError = Schema.TaggedError;

class WorkspaceSettingsInvalid extends taggedError<
  WorkspaceSettingsInvalid,
  { readonly brand: unique symbol }
>()("WorkspaceSettingsInvalid", { file: Schema.String, message: Schema.String }) {}

/** Reports a workspace settings file that msch cannot read, with the reason. */
export const settingsInvalid =
  (file: string) =>
  (reason: string): WorkspaceSettingsInvalid =>
    WorkspaceSettingsInvalid.make({ file, message: `${file}: ${reason}` });

/** A parsed workspace config with the file and directory it belongs to. */
export interface WorkspaceSource {
  readonly file: string;
  readonly directory: string;
  readonly program: unknown;
}

/** Path of a setting in a workspace config, as a section and a key. */
export type SettingsPath = readonly [string, string];

/**
 * Explains that a setting must be written with literal values because the root config reads it
 * without running the file.
 */
const notLiteral = ([outer, inner]: SettingsPath): string =>
  `${outer}.${inner} must be written with literal values, because the root vite.config.ts reads it without running this file. Write the values in place instead of importing them.`;

/** Merges records, later entries winning. */
export const merged = <Value>(
  records: readonly Readonly<Record<string, Value>>[],
): Record<string, Value> => pipe(records, Arr.flatMap(Rec.toEntries), Rec.fromEntries);

/** Picks the named sets a workspace uses, failing on a name that is not defined. */
export const usedFrom = Effect.fn("usedFrom")(function* usedFrom<Value>(
  file: string,
  sets: Readonly<Record<string, Value>>,
  used: readonly string[],
) {
  const unknownSets = pipe(
    used,
    Arr.filter((name) => !Rec.has(sets, name)),
  );
  if (Arr.isReadonlyArrayNonEmpty(unknownSets)) {
    return yield* settingsInvalid(file)(
      `msch has no set named ${Arr.join(unknownSets, ", ")}. Sets msch has: ${Arr.join(Rec.keys(sets), ", ")}.`,
    );
  }
  return pipe(
    used,
    Arr.flatMap((name) => Option.toArray(Rec.get(sets, name))),
  );
});

/** Reads the one value written at a settings path, failing when it is written twice. */
const singleValue = Effect.fn("singleValue")(function* singleValue(
  source: WorkspaceSource,
  path: SettingsPath,
) {
  const found = nestedValues(path)(source.program);
  if (found.length > SINGLE) {
    return yield* settingsInvalid(source.file)(`${Arr.join(path, ".")} appears more than once.`);
  }
  return Arr.head(found);
});

/** What to read from a workspace config: the source, the setting's path and how to decode it. */
export interface LiteralSettingsRequest<Settings> {
  readonly source: WorkspaceSource;
  readonly path: SettingsPath;
  readonly decode: (input: unknown) => Effect.Effect<Settings, Schema.SchemaError>;
}

/**
 * Reads a setting written with literal values in a workspace config, failing when it is not
 * literal.
 */
export const literalSettings = <Settings>({
  source,
  path,
  decode,
}: LiteralSettingsRequest<Settings>): Effect.Effect<
  Option.Option<Settings>,
  WorkspaceSettingsInvalid
> =>
  Effect.gen(function* literalSettingsIn() {
    const node = yield* singleValue(source, path);
    if (Option.isNone(node)) {
      return Option.none();
    }
    const literal = literalOf(node.value);
    if (Option.isNone(literal)) {
      return yield* settingsInvalid(source.file)(notLiteral(path));
    }
    const settings = yield* decode(literal.value).pipe(
      Effect.mapError((error) => settingsInvalid(source.file)(error.message)),
    );
    return Option.some(settings);
  });

/** Parses a config file, failing when it does not parse. */
export const programOf = Effect.fn("programOf")(function* programOf(file: string, text: string) {
  const parsed = yield* Effect.promise(() => parse(file, text, { lang: "ts" }));
  if (Arr.isReadonlyArrayNonEmpty(parsed.errors)) {
    return yield* settingsInvalid(file)("vite.config.ts does not parse.");
  }
  const program: unknown = parsed.program;
  return program;
});

/**
 * A workspace's Vite config as text and parsed program.
 * @internal
 */
export interface WorkspaceConfig {
  readonly file: string;
  readonly source: string;
  readonly program: unknown;
}

/** Reads and parses a workspace's Vite config, if it has one. */
export const workspaceConfigOf = Effect.fn("workspaceConfigOf")(function* workspaceConfigOf(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return Option.none<WorkspaceConfig>();
  }
  const program = yield* programOf(file, text.value);
  return Option.some<WorkspaceConfig>({ file, source: text.value, program });
});

export type { WorkspaceSettingsInvalid };
