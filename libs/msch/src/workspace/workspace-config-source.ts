import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import { parse } from "vite-plus";

import { isWrittenInPlace, literalOf, nestedValues } from "./config-literal.ts";

/** @hime5 msch.workspace-config-source.single */
const SINGLE = 1;

/** @hime5 msch.workspace-config-source.msch-section */
const MSCH_SECTION = "msch";

/** @hime5 msch.workspace-config-source.config-file */
const CONFIG_FILE = "vite.config.ts";

const taggedError = Schema.TaggedError;

class WorkspaceSettingsInvalid extends taggedError<
  WorkspaceSettingsInvalid,
  { readonly brand: unique symbol }
>()("WorkspaceSettingsInvalid", { file: Schema.String, message: Schema.String }) {}

export const settingsInvalid =
  (file: string) =>
  (reason: string): WorkspaceSettingsInvalid =>
    WorkspaceSettingsInvalid.make({ file, message: `${file}: ${reason}` });

/** @hime5 msch.workspace-config-source.workspace-source */
export interface WorkspaceSource {
  readonly file: string;
  readonly directory: string;
  readonly program: unknown;
}

/** @hime5 msch.workspace-config-source.settings-path */
export type SettingsPath = readonly [string, string];

const notLiteral = (path: readonly string[]): string =>
  `${Arr.join(path, ".")} must be written with literal values, because the root vite.config.ts reads it without running this file. Write the values in place instead of importing them.`;

export const merged = <Value>(
  records: readonly Readonly<Record<string, Value>>[],
): Record<string, Value> => pipe(records, Arr.flatMap(Rec.toEntries), Rec.fromEntries);

export const usedFrom = Effect.fn(function* usedFrom<Value>(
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

const singleValue = Effect.fn(function* singleValue(source: WorkspaceSource, path: SettingsPath) {
  const [section] = path;
  if (section === MSCH_SECTION && !isWrittenInPlace(section)(source.program)) {
    return yield* settingsInvalid(source.file)(notLiteral([section]));
  }
  const found = nestedValues(path)(source.program);
  if (found.length > SINGLE) {
    return yield* settingsInvalid(source.file)(`${Arr.join(path, ".")} appears more than once.`);
  }
  return Arr.head(found);
});

export interface LiteralSettingsRequest<Settings> {
  readonly source: WorkspaceSource;
  readonly path: SettingsPath;
  readonly decode: (input: unknown) => Effect.Effect<Settings, Schema.SchemaError>;
}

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

export const programOf = Effect.fn(function* programOf(file: string, text: string) {
  const parsed = yield* Effect.promise(() => parse(file, text, { lang: "ts" }));
  if (Arr.isReadonlyArrayNonEmpty(parsed.errors)) {
    return yield* settingsInvalid(file)("vite.config.ts does not parse.");
  }
  const program: unknown = parsed.program;
  return program;
});

/**
 * @hime5 msch.workspace-config-source.workspace-config
 * @internal
 */
export interface WorkspaceConfig {
  readonly file: string;
  readonly source: string;
  readonly program: unknown;
}

export const workspaceConfigOf = Effect.fn(function* workspaceConfigOf(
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
