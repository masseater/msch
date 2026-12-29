import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { baseName } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { filterUnprovenancedFiles } from "./corpus-provenance.ts";
import { isScriptFile, TS_EXTENSION_SET } from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.allowed-src-files.rule */
const RULE: RuleName = "allowed-src-files";

/** @hime5 msch.allowed-src-files.start */
const START = 0;

/** @hime5 msch.allowed-src-files.plover-name */
const PLOVER_NAME = "plover";

/** @hime5 msch.allowed-src-files.plover-suffix */
const PLOVER_SUFFIX = "/plover";

/** @hime5 msch.allowed-src-files.boundary-test-suffix */
const BOUNDARY_TEST_SUFFIX = ".boundary.test";

/** @hime5 msch.allowed-src-files.test-suffix */
const TEST_SUFFIX = ".test";

/** @hime5 msch.allowed-src-files.test-fixture-suffix */
const TEST_FIXTURE_SUFFIX = ".test.fixture";

/** @hime5 msch.allowed-src-files.server-suffix */
const SERVER_SUFFIX = ".server";

/** @hime5 msch.allowed-src-files.declaration-suffix */
const DECLARATION_SUFFIX = ".d";

/** @hime5 msch.allowed-src-files.config-suffix */
const CONFIG_SUFFIX = ".config";

/** @hime5 msch.allowed-src-files.dot */
const DOT = ".";

const isPloverPackage = (pkg: string): boolean =>
  pkg === PLOVER_NAME || Str.endsWith(PLOVER_SUFFIX)(pkg);

const hasPloverDependency = Effect.fn(function* hasPloverDependency(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.exists((manifest) => {
      const maps = [
        manifest.dependencies,
        manifest.devDependencies,
        manifest.peerDependencies,
        manifest.optionalDependencies,
      ];
      return pipe(
        maps,
        Arr.some((deps) =>
          pipe(
            Option.fromNullishOr(deps),
            Option.exists((record) => pipe(Rec.keys(record), Arr.some(isPloverPackage))),
          ),
        ),
      );
    }),
  );
});

const isSimpleName = (stem: string): boolean => Str.isNonEmpty(stem) && !Str.includes(DOT)(stem);

const stripSuffix = (text: string, suffix: string): string =>
  Str.slice(START, text.length - suffix.length)(text);

const isModuleStem = (stem: string): boolean => {
  if (Str.endsWith(CONFIG_SUFFIX)(stem)) {
    return isSimpleName(stripSuffix(stem, CONFIG_SUFFIX));
  }
  return isSimpleName(stem);
};

const isTestStem = (stem: string, extension: string): Option.Option<boolean> => {
  if (Str.endsWith(BOUNDARY_TEST_SUFFIX)(stem)) {
    return Option.some(isModuleStem(stripSuffix(stem, BOUNDARY_TEST_SUFFIX)));
  }
  if (extension === ".ts" && Str.endsWith(TEST_FIXTURE_SUFFIX)(stem)) {
    return Option.some(isModuleStem(stripSuffix(stem, TEST_FIXTURE_SUFFIX)));
  }
  if (Str.endsWith(TEST_SUFFIX)(stem)) {
    return Option.some(isModuleStem(stripSuffix(stem, TEST_SUFFIX)));
  }
  return Option.none();
};

const isAllowedStem = (stem: string, extension: string, allowsServer: boolean): boolean => {
  const testResult = isTestStem(stem, extension);
  if (Option.isSome(testResult)) {
    return testResult.value;
  }
  if (Str.endsWith(SERVER_SUFFIX)(stem)) {
    return allowsServer && isSimpleName(stripSuffix(stem, SERVER_SUFFIX));
  }
  if (extension === ".ts" && Str.endsWith(DECLARATION_SUFFIX)(stem)) {
    return isSimpleName(stripSuffix(stem, DECLARATION_SUFFIX));
  }
  return isModuleStem(stem);
};

const isAllowedScriptName = (name: string, allowsServer: boolean): boolean => {
  const extension = extname(name);
  if (!TS_EXTENSION_SET.has(extension)) {
    return false;
  }
  return isAllowedStem(stripSuffix(name, extension), extension, allowsServer);
};

const serverNoteOf = (allowsServer: boolean): string => {
  if (allowsServer) {
    return " (or <name>.server.ts/.tsx)";
  }
  return "";
};

const rejectionMessage = (relPath: string, allowsServer: boolean): string =>
  `${relPath} is not one of the allowed file kinds under src/ for an msch.oracles workspace. Use only production modules (<name>.ts/.tsx${serverNoteOf(allowsServer)}), pure oracle tests (<name>.test.ts/.tsx), boundary tests (<name>.boundary.test.ts/.tsx), or pure value fixtures (<name>.test.fixture.ts); remove test-support/spec/helper files.`;

export const checkAllowedSrcFiles = Effect.fn(function* checkAllowedSrcFiles(
  root: string,
  workspace: OracleWorkspace,
) {
  const files = yield* RepositoryFiles;
  const allowsServer = yield* hasPloverDependency(root, workspace.directory);
  const candidates = pipe(
    workspace.srcFiles,
    Arr.filter(isScriptFile),
    Arr.filter((relPath) => !isAllowedScriptName(baseName(relPath), allowsServer)),
  );
  const unbacked = yield* filterUnprovenancedFiles(root, workspace.directory, candidates);
  return pipe(
    unbacked,
    Arr.map((relPath): Problem =>
      problemInFile(RULE)(
        files.join(root, workspace.directory, relPath),
        rejectionMessage(relPath, allowsServer),
      ),
    ),
  );
});
