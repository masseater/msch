import { SCRIPT_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import {
  below,
  hasExtension,
  isRelativeSpecifier,
  parent,
  withinAny,
  withoutSuffix,
} from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { packageNameOf } from "#/package-name/index.ts";
import { parseScript } from "#/parse-script/index.ts";
import { modDirectories } from "#/workspace/mod-directories.ts";

import type { Reading, UsingFile } from "./file-uses.ts";
import { textsIn } from "./launched-programs.ts";

/** @hime5 msch.vendored-dependencies.vendor-directory */
const VENDOR = "vendor";

/** @hime5 msch.vendored-dependencies.scope-directory */
const SCOPE_DIRECTORY = "_";

/** @hime5 msch.vendored-dependencies.scope */
const SCOPE = "@";

/** @hime5 msch.vendored-dependencies.read-concurrency */
const READ_CONCURRENCY = 16;

const isScript = hasExtension(SCRIPT_EXTENSIONS);

const packageOf = (vendored: string): string => {
  const path = withoutSuffix(SCRIPT_EXTENSION.js)(vendored);
  if (Str.startsWith(SCOPE_DIRECTORY)(path)) {
    return packageNameOf(`${SCOPE}${Str.slice(SCOPE_DIRECTORY.length)(path)}`);
  }
  return packageNameOf(path);
};

const relativeImportsIn = Effect.fn(function* relativeImportsIn({ file, text }: UsingFile) {
  const files = yield* RepositoryFiles;
  const { program } = yield* parseScript(file, text).pipe(Effect.orDie);
  return pipe(
    textsIn(program),
    Arr.filter(isRelativeSpecifier),
    Arr.map((specifier) => files.join(parent(file), specifier)),
  );
});

/** @internal */
export const vendoredImports = Effect.fn(function* vendoredImports(
  root: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) =>
      modDirectories(files.join(root, directory)).pipe(
        Effect.map(Arr.map((mod) => files.join(directory, mod, "."))),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  const isListed = (file: string): boolean => Arr.contains(listed, file);
  const mods = Arr.flatten(found);
  const vendors = pipe(
    mods,
    Arr.map((mod) => files.join(mod, VENDOR)),
  );
  const packagesAt = (file: string): readonly string[] =>
    pipe(
      vendors,
      Arr.map((vendor) => below(vendor)(file)),
      Arr.getSomes,
      Arr.map(packageOf),
    );
  const reading: Reading = {
    covers: (file) => isScript(file) && withinAny(mods)(file) && !withinAny(vendors)(file),
    mayName: () => Str.includes(`/${VENDOR}/`),
    namesIn: (source) =>
      relativeImportsIn(source).pipe(
        Effect.map((imported) => pipe(imported, Arr.filter(isListed), Arr.flatMap(packagesAt))),
      ),
  };
  return reading;
});
