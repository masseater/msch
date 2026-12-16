import { baseName, toPosix } from "@r_masseater/quinvaro/path";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { extname } from "pathe";
import { parse } from "vite-plus";

import { MSCH_ORACLES } from "#/build-workspace-settings/index.ts";
import { literalSettings, workspaceConfigOf, workspaceDirectories } from "#/workspace/index.ts";

/** @hime5 msch.oracle-workspaces.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.oracle-workspaces.src-directory */
const SRC_DIR = "src";

/** @hime5 msch.oracle-workspaces.script-extensions */
const SCRIPT_EXTENSIONS = new Set(
  Str.split(" ")(".js .jsx .mjs .mjsx .cjs .cjsx .ts .tsx .mts .mtsx .cts .ctsx"),
);

/** @hime5 msch.oracle-workspaces.ts-extensions */
export const TS_EXTENSIONS: readonly string[] = [".ts", ".tsx"];

/** @hime5 msch.oracle-workspaces.ts-extension-set */
export const TS_EXTENSION_SET = new Set(TS_EXTENSIONS);

/** @hime5 msch.oracle-workspaces.jsx-extensions */
const JSX_EXTENSIONS = new Set([".tsx", ".jsx", ".mtsx", ".mjsx", ".ctsx", ".cjsx"]);

/** @hime5 msch.oracle-workspaces.boundary-suffixes */
const BOUNDARY_SUFFIXES = [".boundary.test.ts", ".boundary.test.tsx"] as const;

/** @hime5 msch.oracle-workspaces.test-suffixes */
const TEST_SUFFIXES = [".test.ts", ".test.tsx"] as const;

/** @hime5 msch.oracle-workspaces.declaration-suffix */
const DECLARATION_SUFFIX = ".d.ts";

/** @hime5 msch.oracle-workspaces.ast-node */
export type AstNode = Readonly<Record<string, unknown>>;

/** @hime5 msch.oracle-workspaces.oracle-workspace */
export interface OracleWorkspace {
  readonly directory: string;
  readonly configFile: string;
  readonly program: unknown;
  readonly srcFiles: readonly string[];
}

export const isAstNode = (value: unknown): value is AstNode => Predicate.isReadonlyObject(value);

export const stringField = (node: AstNode, key: string): Option.Option<string> => {
  const value = node[key];
  if (Predicate.isString(value)) {
    return Option.some(value);
  }
  return Option.none();
};

export const numberField = (node: AstNode, key: string): Option.Option<number> => {
  const value = node[key];
  if (Predicate.isNumber(value)) {
    return Option.some(value);
  }
  return Option.none();
};

export const isScriptFile = (filePath: string): boolean => SCRIPT_EXTENSIONS.has(extname(filePath));

export const isDeclarationFile = (filePath: string): boolean =>
  Str.endsWith(DECLARATION_SUFFIX)(baseName(filePath));

export const isBoundaryTestFile = (filePath: string): boolean => {
  const name = baseName(filePath);
  return pipe(
    BOUNDARY_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(name)),
  );
};

export const isOracleTestFile = (filePath: string): boolean => {
  if (isBoundaryTestFile(filePath)) {
    return false;
  }
  const name = baseName(filePath);
  return pipe(
    TEST_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(name)),
  );
};

/** @hime5 msch.oracle-workspaces.test-fixture-suffix */
const TEST_FIXTURE_SUFFIX = ".test.fixture.ts";

export const isTestFixtureFile = (filePath: string): boolean =>
  Str.endsWith(TEST_FIXTURE_SUFFIX)(baseName(filePath));

export const isTestFile = (filePath: string): boolean =>
  isBoundaryTestFile(filePath) || isOracleTestFile(filePath) || isTestFixtureFile(filePath);

export const parseProgram = Effect.fn("parseProgram")(function* parseProgram(
  filePath: string,
  source: string,
) {
  const parsed = yield* Effect.promise(() => {
    if (JSX_EXTENSIONS.has(extname(filePath))) {
      return parse(filePath, source, { lang: "tsx" });
    }
    return parse(filePath, source, { lang: "ts" });
  });
  if (Arr.isReadonlyArrayNonEmpty(parsed.errors)) {
    return Option.none<AstNode>();
  }
  const program: unknown = parsed.program;
  if (!isAstNode(program)) {
    return Option.none<AstNode>();
  }
  return Option.some(program);
});

const collectSrcFiles = Effect.fn("collectSrcFiles")(function* collectSrcFiles(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const srcRoot = files.join(root, directory, SRC_DIR);
  const walked = yield* files.walkDirectory(srcRoot);
  const checked = yield* Effect.forEach(
    walked,
    (entry) =>
      files.isDirectory(files.join(srcRoot, entry)).pipe(
        Effect.map((isDir) => {
          if (Option.isSome(isDir) && isDir.value) {
            return Option.none<string>();
          }
          return Option.some(`${SRC_DIR}/${toPosix(entry)}`);
        }),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.sort(Arr.getSomes(checked), Order.String);
});

const oracleWorkspaceIn = Effect.fn("oracleWorkspaceIn")(function* oracleWorkspaceIn(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  if (Option.isNone(config)) {
    return Option.none<OracleWorkspace>();
  }
  const { file, program } = config.value;
  const enabled = yield* literalSettings({
    source: { file, directory, program },
    path: MSCH_ORACLES,
    decode: Schema.decodeUnknownEffect(Schema.Literal(true)),
  });
  if (Option.isNone(enabled)) {
    return Option.none<OracleWorkspace>();
  }
  const srcFiles = yield* collectSrcFiles(root, directory);
  return Option.some<OracleWorkspace>({
    directory,
    configFile: file,
    program,
    srcFiles,
  });
});

export const oracleWorkspaces = Effect.fn("oracleWorkspaces")(function* oracleWorkspaces(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) => oracleWorkspaceIn(root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});

export { filterUnprovenancedFiles } from "./corpus-provenance.ts";
