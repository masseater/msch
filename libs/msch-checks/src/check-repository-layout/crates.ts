import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { cratesIn, workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type Crate = Effect.Success<ReturnType<typeof cratesIn>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.crates.version-rule */
const RULE: RuleName = "release-version";

/** @hime5 msch.crates.app-directories */
const APP_DIRECTORIES: readonly string[] = ["", "src-tauri", "crate"];

/** @hime5 msch.crates.cargo-file */
const CARGO_FILE = CARGO_TOML_FILE;

/** @hime5 msch.crates.separator */
const SEPARATOR = "/";

/** @hime5 msch.crates.file-start */
const FILE_START = 1;

/** @hime5 msch.crates.read-concurrency */
const READ_CONCURRENCY = 8;

const problemIn = Effect.fn(function* problemIn(
  root: string,
  directories: readonly string[],
  crate: Crate,
) {
  const files = yield* RepositoryFiles;
  const directory = files.relative(root, files.dirname(crate.manifest));
  const workspace = pipe(
    directories,
    Arr.findFirst((candidate) =>
      pipe(
        APP_DIRECTORIES,
        Arr.map((inner) =>
          pipe([candidate, inner], Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR)),
        ),
        Arr.contains(directory),
      ),
    ),
  );
  if (Option.isNone(workspace)) {
    return Option.none<Problem>();
  }
  const text = yield* files.readFile(files.join(root, workspace.value, PACKAGE_JSON_FILE));
  const version = pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.flatMap(({ version: own }) => Option.fromUndefinedOr(own)),
  );
  if (Option.isNone(version) || version.value === crate.version) {
    return Option.none<Problem>();
  }
  return Option.some<Problem>({
    file: crate.manifest,
    line: FILE_START,
    column: FILE_START,
    rule: RULE,
    message: `crate ${crate.name} is version ${crate.version} but ${workspace.value}/${PACKAGE_JSON_FILE} is ${version.value}. msch publish releases the version in package.json, and \`msch publish propose\` raises both together.`,
  });
});

/** @internal */
export const checkCrates = Effect.fn(function* checkCrates(root: string) {
  const files = yield* RepositoryFiles;
  const cargo = yield* files.exists(files.join(root, CARGO_FILE));
  if (!cargo) {
    return [];
  }
  const directories = yield* workspaceDirectories(root);
  const crates = yield* cratesIn(root);
  const found = yield* Effect.forEach(crates, (crate) => problemIn(root, directories, crate), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
