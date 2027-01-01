import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { WORKSPACE_GROUPS } from "@r_masseater/msch-vocabulary";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { addedGroups } from "./added-groups.ts";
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
const unused = problemInFile("unused-workspace-group");

const topOf = (file: string): string => Arr.headNonEmpty(Str.split(SEPARATOR)(file));

const isInDirectory = Str.includes(SEPARATOR);

const isStandard = (group: string): boolean => Arr.contains<string>(WORKSPACE_GROUPS, group);

const isWithin =
  (directories: readonly string[]) =>
  (file: string): boolean =>
    pipe(
      directories,
      Arr.some((directory) => Str.startsWith(`${directory}${SEPARATOR}`)(file)),
    );

/** @hime5 msch.workspace-groups.layout */
interface Layout {
  readonly added: readonly string[];
  readonly directories: readonly string[];
  readonly listed: readonly string[];
}

/** @hime5 msch.workspace-groups.stray */
interface Stray {
  readonly path: string;
  readonly message: string;
}

const isGroupOf =
  ({ added }: Layout) =>
  (path: string): boolean =>
    isStandard(topOf(path)) || Arr.contains(added, topOf(path));

const workspacesElsewhere = (layout: Layout): readonly Stray[] =>
  pipe(
    layout.directories,
    Arr.filter((directory) => !isGroupOf(layout)(directory)),
    Arr.map((directory) => ({
      path: `${directory}${SEPARATOR}${PACKAGE_JSON_FILE}`,
      message: `is the manifest of a workspace outside ${STANDARD_LIST}. Move the workspace into the one of its kind, or name its top-level directory in msch.workspaceGroups of the root ${VITE_CONFIG_FILE} when none of them describes it.`,
    })),
  );

const codeMessage = (file: string): string => {
  const reason = `is code outside ${STANDARD_LIST}. The root of the repository holds only settings and documents.`;
  if (!isInDirectory(file)) {
    return `${reason} Move the file into a workspace.`;
  }
  return `${reason} Move the code in ${topOf(file)}/ into a workspace, or name ${topOf(file)} in msch.workspaceGroups of the root ${VITE_CONFIG_FILE} when none of them describes it.`;
};

const codeAtTheRoot = (layout: Layout): readonly Stray[] => {
  const isInGroup = isGroupOf(layout);
  const isInWorkspace = isWithin(layout.directories);
  return pipe(
    layout.listed,
    Arr.filter(isLooseCode),
    Arr.filter((file) => !isInDirectory(file) || (!isInGroup(file) && !isInWorkspace(file))),
    Arr.dedupeWith((first, second) => topOf(first) === topOf(second)),
    Arr.map((file) => ({
      path: file,
      message: codeMessage(file),
    })),
  );
};

const idleGroups = ({ added, directories, listed }: Layout): readonly Stray[] => {
  const code = pipe(listed, Arr.filter(isLooseCode), Arr.filter(isInDirectory));
  const used = new Set(pipe([...directories, ...code], Arr.map(topOf)));
  return pipe(
    added,
    Arr.filter((group) => isStandard(group) || !used.has(group)),
    Arr.map((group) => ({
      path: VITE_CONFIG_FILE,
      message: `names ${group} in msch.workspaceGroups, but it is a standard group or holds neither a workspace nor code. Delete the entry.`,
    })),
  );
};

/** @internal */
export const checkWorkspaceGroups = Effect.fn(function* checkWorkspaceGroups(root: string) {
  const files = yield* RepositoryFiles;
  const [added, directories, listed] = yield* Effect.all(
    [addedGroups(root), workspaceDirectories(root), files.ownedFiles(root)],
    { concurrency: "unbounded" },
  );
  const layout: Layout = { added, directories, listed };
  const reported =
    (problem: ReturnType<typeof problemInFile>) =>
    ({ path, message }: Stray): ReturnType<typeof problem> =>
      problem(files.join(root, path), message);
  return [
    ...Arr.map(workspacesElsewhere(layout), reported(misplaced)),
    ...Arr.map(codeAtTheRoot(layout), reported(rootCode)),
    ...Arr.map(idleGroups(layout), reported(unused)),
  ];
});
