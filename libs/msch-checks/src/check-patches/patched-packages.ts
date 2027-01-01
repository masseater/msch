import { WORKSPACE_SECTION } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { workspaceDeviations } from "#/check-upstream-exits/index.ts";

/** @hime5 msch.patched-packages.file */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.patched-packages.version-separator */
const VERSION_SEPARATOR = "@";

/** @hime5 msch.patched-packages.start */
const START = 0;

/** @hime5 msch.patched-packages.one */
const ONE = 1;

/** @hime5 msch.patched-packages.patched-package */
export interface PatchedPackage {
  readonly file: string;
  readonly source: string;
  readonly index: number;
  readonly name: string;
  readonly version: Option.Option<string>;
}

const nameAndVersion = (key: string): Pick<PatchedPackage, "name" | "version"> =>
  pipe(
    Str.lastIndexOf(VERSION_SEPARATOR)(key),
    Option.filter((index) => index > START),
    Option.match({
      onNone: () => ({ name: key, version: Option.none() }),
      onSome: (index) => ({
        name: Str.slice(START, index)(key),
        version: Option.some(Str.slice(index + ONE)(key)),
      }),
    }),
  );

export const patchedPackages = Effect.fn(function* patchedPackages(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, WORKSPACE_FILE);
  const text = yield* files.readFile(file);
  const source = Option.getOrElse(text, () => "");
  return pipe(
    workspaceDeviations(source).entries,
    Arr.filter(({ section }) => section === WORKSPACE_SECTION.patchedDependencies),
    Arr.map(({ key, index }): PatchedPackage => {
      const { name, version } = nameAndVersion(key);
      return { file, source, index, name, version };
    }),
  );
});
