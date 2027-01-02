import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { baseName } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";

/** @hime5 msch.workspace-names.core-name */
const CORE_NAME = /(?:^|-)core$/u;

const vague = problemInFile("workspace-name");

const messageFor = (name: string): string =>
  `is the manifest of a workspace called ${name}. "core" does not say what the workspace holds, so anything ends up in it. Name the workspace and its directory after what it does, or move its code into the workspace that uses it.`;

const coreNameIn =
  (directory: string) =>
  (text: Option.Option<string>): Option.Option<string> =>
    text.pipe(
      Option.flatMap(decodePackageJson),
      Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
      Option.toArray,
      Arr.append(directory),
      Arr.findFirst((name) => CORE_NAME.test(baseName(name))),
    );

/** @internal */
export const checkWorkspaceNames = Effect.fn(function* checkWorkspaceNames(root: string) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) => {
      const manifest = files.join(root, directory, PACKAGE_JSON_FILE);
      return files
        .readFile(manifest)
        .pipe(
          Effect.map(coreNameIn(directory)),
          Effect.map(Option.map((name) => vague(manifest, messageFor(name)))),
        );
    },
    { concurrency: "unbounded" },
  );
  return Arr.getSomes(found);
});
