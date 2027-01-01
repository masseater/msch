import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { WORKSPACE_GROUPS } from "@r_masseater/msch-vocabulary";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { withinAny } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { isLooseCode } from "./loose-code.ts";

/** @hime5 msch.workspace-groups.separator */
const SEPARATOR = "/";

/** @hime5 msch.workspace-groups.standard-list */
const STANDARD_LIST = pipe(
  WORKSPACE_GROUPS,
  Arr.map((group) => `${group}/`),
  Arr.join(", "),
);

const misplaced = problemInFile("workspace-placement");
const rootCode = problemInFile("root-code");

const topOf = (file: string): string => Arr.headNonEmpty(Str.split(SEPARATOR)(file));

const isInDirectory = Str.includes(SEPARATOR);

const isInGroup = (path: string): boolean => Arr.contains<string>(WORKSPACE_GROUPS, topOf(path));

/** @hime5 msch.workspace-groups.layout */
interface Layout {
  readonly directories: readonly string[];
  readonly listed: readonly string[];
}

/** @hime5 msch.workspace-groups.stray */
interface Stray {
  readonly path: string;
  readonly message: string;
}

const workspacesElsewhere = ({ directories }: Layout): readonly Stray[] =>
  pipe(
    directories,
    Arr.filter((directory) => !isInGroup(directory)),
    Arr.map((directory) => ({
      path: `${directory}${SEPARATOR}${PACKAGE_JSON_FILE}`,
      message: `is the manifest of a workspace outside ${STANDARD_LIST}. Move the workspace into the one of its kind.`,
    })),
  );

const codeMessage = (file: string): string => {
  const reason = `is code outside ${STANDARD_LIST}. The root of the repository holds only settings and documents.`;
  if (!isInDirectory(file)) {
    return `${reason} Move the file into a workspace.`;
  }
  return `${reason} Move the code in ${topOf(file)}/ into a workspace.`;
};

const codeAtTheRoot = ({ directories, listed }: Layout): readonly Stray[] => {
  const isInWorkspace = withinAny(directories);
  return pipe(
    listed,
    Arr.filter(isLooseCode),
    Arr.filter((file) => !isInDirectory(file) || (!isInGroup(file) && !isInWorkspace(file))),
    Arr.dedupeWith((first, second) => topOf(first) === topOf(second)),
    Arr.map((file) => ({
      path: file,
      message: codeMessage(file),
    })),
  );
};

/** @internal */
export const checkWorkspaceGroups = Effect.fn(function* checkWorkspaceGroups(root: string) {
  const files = yield* RepositoryFiles;
  const [directories, listed] = yield* Effect.all(
    [workspaceDirectories(root), files.ownedFiles(root)],
    { concurrency: "unbounded" },
  );
  const layout: Layout = { directories, listed };
  const reported =
    (problem: ReturnType<typeof problemInFile>) =>
    ({ path, message }: Stray): ReturnType<typeof problem> =>
      problem(files.join(root, path), message);
  return [
    ...Arr.map(workspacesElsewhere(layout), reported(misplaced)),
    ...Arr.map(codeAtTheRoot(layout), reported(rootCode)),
  ];
});
