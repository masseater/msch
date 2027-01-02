import { publishedProjects } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { fileProblem } from "#/check-placement/member-sources.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.license-files.rule */
const RULE: RuleName = "license-files";

/** @hime5 msch.license-files.file */
const LICENSE_FILE = "LICENSE";

/** @hime5 msch.license-files.root-directory */
const ROOT_DIRECTORY = "";

/** @hime5 msch.license-files.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.license-files.license */
interface License {
  readonly heading: string;
  readonly message: string;
}

/** @hime5 msch.license-files.root-license */
const ROOT_LICENSE: License = {
  heading: "GNU AFFERO GENERAL PUBLIC LICENSE",
  message:
    "is not AGPL-3.0. A repository that publishes packages is under AGPL-3.0, and only the directory of each package published to npm is under MIT.",
};

/** @hime5 msch.license-files.package-license */
const PACKAGE_LICENSE: License = {
  heading: "MIT License",
  message:
    "is not the MIT License. This package is published to npm, so put the MIT License in its directory. Without it, the AGPL-3.0 of the repository applies to everyone who installs the package.",
};

const headingOf = (source: string): string =>
  pipe(
    Str.split(source, "\n"),
    Arr.map(Str.trim),
    Arr.findFirst(Str.isNonEmpty),
    Option.getOrElse(() => ""),
  );

const problemIn = Effect.fn(function* problemIn(
  root: string,
  directory: string,
  { heading, message }: License,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, LICENSE_FILE);
  const source = yield* files.readFile(file);
  if (Option.exists(source, (text) => headingOf(text) === heading)) {
    return Option.none<Problem>();
  }
  return Option.some(fileProblem({ file, rule: RULE, message }));
});

/** @internal */
export const checkLicenseFiles = Effect.fn(function* checkLicenseFiles(root: string) {
  const projects = yield* publishedProjects(root);
  if (Arr.isReadonlyArrayEmpty(projects)) {
    return [];
  }
  const packages = pipe(
    projects,
    Arr.map(({ directory }) => [directory, PACKAGE_LICENSE] as const),
  );
  const publishesRoot = pipe(
    projects,
    Arr.some(({ directory }) => directory === ROOT_DIRECTORY),
  );
  const repository = pipe(
    [[ROOT_DIRECTORY, ROOT_LICENSE] as const],
    Arr.filter(() => !publishesRoot),
  );
  const found = yield* Effect.forEach(
    [...repository, ...packages],
    ([directory, license]) => problemIn(root, directory, license),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
