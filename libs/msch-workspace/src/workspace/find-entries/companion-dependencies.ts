import { NODE_MODULES_DIRECTORY, SCRIPT_EXTENSIONS, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { baseName, hasExtension, isTestFile } from "@r_masseater/quinvaro";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { parseScript } from "#/parse-script/index.ts";

import type { DeclaringWorkspace } from "./declared-dependencies.ts";
import type { Reading, UsingFile } from "./file-uses.ts";
import { launchesOf, textsIn } from "./launched-programs.ts";

/** @hime5 msch.companion-dependencies.companion */
interface Companion {
  readonly name: string;
  readonly tool: string;
  readonly command: string;
}

/** @hime5 msch.companion-dependencies.companions */
const COMPANIONS: readonly Companion[] = [
  { name: "fallow-similar-code", tool: "fallow", command: "similar-code" },
];

const isScript = hasExtension(SCRIPT_EXTENSIONS);

const declaredCompanions = ({ declared }: DeclaringWorkspace): readonly Companion[] =>
  pipe(
    COMPANIONS,
    Arr.filter(({ name, tool }) => Arr.contains(declared, name) && Arr.contains(declared, tool)),
  );

const argumentsIn = (file: string, program: unknown): readonly string[] => {
  if (baseName(file) === VITE_CONFIG_FILE) {
    return pipe(
      launchesOf(program),
      Arr.flatMap(({ args }) => args),
    );
  }
  return textsIn(program);
};

const installedVersion = Effect.fn(function* installedVersion(directory: string, name: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(directory, NODE_MODULES_DIRECTORY, name));
  return pipe(
    manifest,
    Option.flatMap(({ version }) => Option.fromUndefinedOr(version)),
  );
});

const isFoundBy =
  (directory: string) =>
  ({ name, tool }: Companion): Effect.Effect<boolean, never, RepositoryFiles> =>
    Effect.all([installedVersion(directory, name), installedVersion(directory, tool)], {
      concurrency: 1,
    }).pipe(
      Effect.map(Option.all),
      Effect.map(Option.exists(([companion, started]) => companion === started)),
    );

/** @internal */
export const companionCommands = (root: string): Reading => {
  const namesIn = Effect.fn(function* namesIn({ file, text, owner }: UsingFile) {
    const files = yield* RepositoryFiles;
    const { program } = yield* parseScript(file, text).pipe(Effect.orDie);
    const given = argumentsIn(file, program);
    const started = pipe(
      declaredCompanions(owner),
      Arr.filter(({ command }) => Arr.contains(given, command)),
    );
    const found = yield* Effect.filter(started, isFoundBy(files.join(root, owner.directory)), {
      concurrency: 1,
    });
    return pipe(
      found,
      Arr.map(({ name }) => name),
    );
  });
  return {
    covers: (file) => isScript(file) && !isTestFile(file),
    mayName: (owner) => (text) =>
      pipe(
        declaredCompanions(owner),
        Arr.some(({ command }) => Str.includes(command)(text)),
      ),
    namesIn,
  };
};
