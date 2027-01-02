import { CARGO_DEPENDENCY_TABLES } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type TomlEntry = ReturnType<typeof tomlEntries>[number];

/** @hime5 msch.repeated-versions.rule */
const RULE: RuleName = "repeated-crate-version";

/** @hime5 msch.repeated-versions.workspace-table */
const WORKSPACE = "workspace";

/** @hime5 msch.repeated-versions.version-key */
const VERSION = "version";

/** @hime5 msch.repeated-versions.tail */
const TAIL = 1;

/** @hime5 msch.repeated-versions.alone */
const ALONE = 1;

/** @hime5 msch.repeated-versions.start */
const START = 0;

/**
 * @hime5 msch.repeated-versions.manifest
 * @internal
 */
export interface ManifestSource {
  readonly file: string;
  readonly text: string;
}

/** @hime5 msch.repeated-versions.written */
interface WrittenVersion {
  readonly source: ManifestSource;
  readonly crate: string;
  readonly version: string;
  readonly start: number;
  readonly shared: boolean;
}

const textAt = (entries: readonly TomlEntry[], path: readonly string[]): Option.Option<string> =>
  pipe(
    entries,
    Arr.findFirst((entry) => Arr.join(entry.path, "\n") === Arr.join(path, "\n")),
    Option.map(({ pair }) => pair.value),
    Option.flatMap((value) => {
      if (value.type === "TOMLValue" && value.kind === "string") {
        return Option.some(value.value);
      }
      return Option.none();
    }),
  );

const isDependencyTable = (path: readonly string[]): boolean =>
  pipe(
    Arr.last(path),
    Option.exists((name) =>
      pipe(
        CARGO_DEPENDENCY_TABLES,
        Arr.some((table) => table === name),
      ),
    ),
  );

const dependencyPathOf = (path: readonly string[]): Option.Option<readonly string[]> => {
  if (isDependencyTable(Arr.dropRight(path, TAIL))) {
    return Option.some(path);
  }
  const owner = Arr.dropRight(path, TAIL);
  return Option.liftPredicate(
    owner,
    (found) =>
      Option.contains(Arr.last(path), VERSION) && isDependencyTable(Arr.dropRight(found, TAIL)),
  );
};

const versionsIn = (source: ManifestSource): readonly WrittenVersion[] => {
  const entries = pipe(
    readTomlProgram(source.text),
    Option.map(tomlEntries),
    Option.getOrElse((): readonly TomlEntry[] => []),
  );
  return pipe(
    entries,
    Arr.flatMap((entry) =>
      pipe(
        Option.all([dependencyPathOf(entry.path), textAt(entries, entry.path)]),
        Option.filter(([path]) => Option.isNone(textAt(entries, [...path, "path"]))),
        Option.map(([path, version]): WrittenVersion => ({
          source,
          crate: pipe(
            textAt(entries, [...path, "package"]),
            Option.orElse(() => Arr.last(path)),
            Option.getOrElse(() => ""),
          ),
          version,
          start: entry.pair.range[START],
          shared: Option.contains(Arr.head(path), WORKSPACE),
        })),
        Option.toArray,
      ),
    ),
  );
};

const problemOf = (
  { source, crate, version, start }: WrittenVersion,
  written: number,
): Problem => ({
  file: source.file,
  ...positionOf(source.text)(start),
  rule: RULE,
  message: `The version of ${crate} (${version}) is written in ${String(written)} Cargo.toml files of this Cargo workspace, so they can drift apart. Write it once under [workspace.dependencies] of the root Cargo.toml and put workspace = true here, next to the features of this crate.`,
});

/** @internal */
export const repeatedVersionProblems = (
  manifests: readonly ManifestSource[],
): readonly Problem[] => {
  const written = pipe(manifests, Arr.flatMap(versionsIn));
  const filesNaming = (crate: string): readonly string[] =>
    pipe(
      written,
      Arr.filter((found) => found.crate === crate),
      Arr.map(({ source }) => source.file),
      Arr.dedupe,
    );
  return pipe(
    written,
    Arr.filter(({ crate, shared }) => !shared && filesNaming(crate).length > ALONE),
    Arr.map((found) => problemOf(found, filesNaming(found.crate).length)),
  );
};
