import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import {
  cratesIn,
  hasCargoTask,
  hasVerifyTask,
  owningWorkspace,
  workspaceDirectories,
} from "#/shared/workspace/index.ts";
import type { Crate } from "#/shared/workspace/index.ts";

/** @hime5 msch.crates.unverified-rule Rule that reports a Rust crate no verify task checks. */
const RULE: RuleName = "unverified-crate";

/** @hime5 msch.crates.version-rule Rule that reports an app crate whose version differs from its package.json. */
const VERSION_RULE: RuleName = "release-version";

/** @hime5 msch.crates.app-directories Places inside a workspace where an app's crate sits: the workspace itself or its Tauri directory. */
const APP_DIRECTORIES: readonly string[] = ["", "src-tauri"];

/** @hime5 msch.crates.cargo-file Root manifest whose presence means the repository has Rust crates. */
const CARGO_FILE = "Cargo.toml";

/** @hime5 msch.crates.config-file Workspace config that must declare a verify task for its crates. */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.crates.separator Joins a workspace directory and its inner app directory. */
const SEPARATOR = "/";

/** @hime5 msch.crates.first Line and column findings on a crate manifest point at. */
const FIRST = 1;

/** @hime5 msch.crates.read-concurrency How many crates are checked at once. */
const READ_CONCURRENCY = 8;

const problemFor = (crate: Crate, message: string): Problem => ({
  file: crate.manifest,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message: `crate ${crate.name} ${message}, so vp run verify never checks it.`,
});

const problemIn = Effect.fn("problemIn")(function* problemIn(
  root: string,
  directories: readonly string[],
  crate: Crate,
) {
  const files = yield* RepositoryFiles;
  const workspace = owningWorkspace(directories)(
    files.relative(root, files.dirname(crate.manifest)),
  );
  if (Option.isNone(workspace)) {
    return Option.some(problemFor(crate, "is outside every workspace package"));
  }
  const verified = yield* hasVerifyTask(files.join(root, workspace.value, CONFIG_FILE));
  if (verified) {
    return Option.none<Problem>();
  }
  return Option.some(
    problemFor(crate, `is in ${workspace.value}, whose ${CONFIG_FILE} has no verify task`),
  );
});

const versionProblemIn = Effect.fn("versionProblemIn")(function* versionProblemIn(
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
    line: FIRST,
    column: FIRST,
    rule: VERSION_RULE,
    message: `crate ${crate.name} is version ${crate.version} but ${workspace.value}/${PACKAGE_JSON_FILE} is ${version.value}. msch publish releases the version in package.json, and \`msch publish propose\` raises both together.`,
  });
});

const lintedPerWorkspace = (config: string): Effect.Effect<boolean> =>
  Effect.map(hasCargoTask(config), (atRoot) => !atRoot);

/** @internal */
export const checkCrates = Effect.fn("checkCrates")(function* checkCrates(root: string) {
  const files = yield* RepositoryFiles;
  const cargo = yield* files.exists(files.join(root, CARGO_FILE));
  if (!cargo) {
    return [];
  }
  const directories = yield* workspaceDirectories(root);
  const crates = yield* cratesIn(root);
  const notAtRoot = yield* Effect.cached(lintedPerWorkspace(files.join(root, CONFIG_FILE)));
  const unverified = (
    crate: Crate,
  ): Effect.Effect<Option.Option<Problem>, never, RepositoryFiles> =>
    problemIn(root, directories, crate).pipe(Effect.when(notAtRoot), Effect.map(Option.flatten));
  const found = yield* Effect.forEach(
    crates,
    (crate) =>
      Effect.all([unverified(crate), versionProblemIn(root, directories, crate)], {
        concurrency: "unbounded",
      }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(Arr.flatten(found));
});
