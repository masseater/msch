import { SCRIPT_EXTENSIONS, TSCONFIG_FILE } from "@r_masseater/glossary";
import {
  CARGO_LOCK_FILE,
  CARGO_TOML_FILE,
  RUST_TOOLCHAIN_FILE,
} from "@r_masseater/msch-vocabulary";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

/** @hime5 msch.units.path-separator */
const SEPARATOR = "/";

/** @hime5 msch.units.source-extensions */
const SOURCE_EXTENSIONS = new Set<string>(SCRIPT_EXTENSIONS);

/** @hime5 msch.units.config-extensions */
export const CONFIG_EXTENSIONS: ReadonlySet<string> = new Set(
  pipe(
    SCRIPT_EXTENSIONS,
    Arr.filter((ext) => !Str.endsWith("x")(ext)),
  ),
);

/** @hime5 msch.snapshot.shared-files */
export const SHARED_FILES: ReadonlySet<string> = new Set([
  ".cargo/config.toml",
  ".gitignore",
  CARGO_LOCK_FILE,
  CARGO_TOML_FILE,
  RUST_TOOLCHAIN_FILE,
  TSCONFIG_FILE,
]);

/** @hime5 msch.units.root-unit */
export const ROOT_UNIT = ".";

/** @hime5 msch.units.unit-paths */
export interface UnitPaths {
  readonly name: string;
  readonly paths: readonly string[];
}

/** @hime5 msch.units.unit */
export interface Unit extends UnitPaths {
  readonly key: string;
}

/** @hime5 msch.units.keys */
export type Keys = Readonly<Record<string, string>>;

/** @hime5 msch.units.contents */
interface Contents {
  readonly names: readonly string[];
  readonly listed: readonly string[];
}

export const isSourceFile = (file: string): boolean => SOURCE_EXTENSIONS.has(extname(file));

const deepestFirst = Order.mapInput(Order.flip(Order.Number), (name: string) => name.length);

export const ownerAmong = (names: readonly string[]): ((file: string) => string) => {
  const ordered = Arr.sort(names, deepestFirst);
  return (file) =>
    pipe(
      ordered,
      Arr.findFirst((name) => Str.startsWith(`${name}${SEPARATOR}`)(file)),
      Option.getOrElse(() => ROOT_UNIT),
    );
};

const rootPaths = (names: readonly string[], owned: readonly string[]): readonly string[] =>
  pipe(
    owned,
    Arr.map((file) => {
      const [top] = Str.split(file, SEPARATOR);
      const holdsMembers = pipe(
        names,
        Arr.some((name) => Str.startsWith(`${top}${SEPARATOR}`)(name)),
      );
      if (holdsMembers) {
        return file;
      }
      return top;
    }),
    Arr.dedupe,
    Arr.sortBy(Str.Order),
  );

const ownedBy = (
  owned: Readonly<Record<string, readonly string[]>>,
  name: string,
): readonly string[] => Option.getOrElse(Rec.get(owned, name), (): readonly string[] => []);

export const unitsWith = ({ names, listed }: Contents, keys: Keys): readonly Unit[] => {
  const owned = Arr.groupBy(listed, ownerAmong(names));
  const unitOf = (name: string, paths: readonly string[]): Unit => ({
    name,
    paths,
    key: Option.getOrElse(Rec.get(keys, name), () => ""),
  });
  return [
    unitOf(ROOT_UNIT, rootPaths(names, ownedBy(owned, ROOT_UNIT))),
    ...pipe(
      names,
      Arr.map((name) => unitOf(name, [name])),
    ),
  ];
};

/** @internal */
export const unitPathsOf = Effect.fn(function* unitPathsOf(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = yield* workspaceDirectories(root);
  return pipe(
    unitsWith({ names, listed }, {}),
    Arr.map(({ name, paths }): UnitPaths => ({ name, paths })),
  );
});
