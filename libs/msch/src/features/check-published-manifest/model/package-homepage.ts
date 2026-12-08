import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

/**
 * Rule that makes a published package link to its own directory on GitHub.
 * @hime5 msch.package-homepage.rule
 */
const RULE: RuleName = "package-homepage";

/**
 * Branch the homepage link points into.
 * @hime5 msch.package-homepage.branch
 */
const BRANCH = "main";

/**
 * Directory of the root package, which links to the repository itself.
 * @hime5 msch.package-homepage.root-directory
 */
const ROOT_DIRECTORY = ".";

/**
 * Offset used when no key of the manifest can be found.
 * @hime5 msch.package-homepage.start
 */
const START = 0;

/**
 * Manifest keys a homepage finding points at, in order of preference.
 * @hime5 msch.package-homepage.keys
 */
const KEYS = ['"homepage"', '"repository"', '"name"'] as const;

/** Shape of the repository field written as an object. */
const RepositoryObject = Schema.Struct({
  url: Schema.String,
  directory: Schema.optional(Schema.String),
});

/** Reads the repository field when written as an object. */
const decodeRepository = Schema.decodeUnknownOption(RepositoryObject);

/** Explains the repository field a published package must declare. */
const repositoryMissing = (directory: string): string =>
  `Published packages declare \`repository\` as \`{ "type": "git", "url": "git+https://github.com/<owner>/<repository>.git", "directory": "${directory}" }\` so that npm and \`npm repo\` link to the source.`;

/** Explains that the repository directory must name the package in a monorepo. */
const directoryWrong = (directory: string): string =>
  `In a monorepo \`repository.directory\` names the package directory, so npm links to the package and not to the repository root. Set it to "${directory}".`;

/** Explains that the homepage must point at the package rather than the repository root. */
const homepageWrong = (homepage: string): string =>
  `\`homepage\` is the link npm shows as the package's home, and the repository root is not the package. Set it to "${homepage}".`;

/** Turns a git repository URL into the web URL of the repository. */
const repositoryUrlOf = (url: string): string =>
  pipe(url, Str.replace(/^git\+/u, ""), Str.replace(/\.git$/u, ""));

/** Builds the GitHub link to a package's directory and readme. */
const homepageOf = (url: string, directory: string): string =>
  `${repositoryUrlOf(url)}/tree/${BRANCH}/${directory}#readme`;

/** Lists what is wrong with the repository directory and homepage of a manifest. */
const repositoryMessages =
  (manifest: PackageJson, directory: string) =>
  (repository: typeof RepositoryObject.Type): readonly string[] => {
    const expected = homepageOf(repository.url, directory);
    const wrongDirectory = directoryWrong(directory);
    const wrongHomepage = homepageWrong(expected);
    return Arr.getSomes([
      Option.liftPredicate(wrongDirectory, () => repository.directory !== directory),
      Option.liftPredicate(wrongHomepage, () => manifest.homepage !== expected),
    ]);
  };

/** Lists what is wrong with how a manifest links to its source. */
const messagesOf = (manifest: PackageJson, directory: string): readonly string[] =>
  pipe(
    decodeRepository(manifest.repository),
    Option.match({
      onNone: () => [repositoryMissing(directory)],
      onSome: repositoryMessages(manifest, directory),
    }),
  );

/** Finds where to point a finding about the manifest's links. */
const firstKeyIndex = (source: string): number =>
  pipe(
    KEYS,
    Arr.findFirst((key) => Str.includes(key)(source)),
    Option.flatMap((key) => Str.indexOf(key)(source)),
    Option.getOrElse(() => START),
  );

/**
 * Reports a published package that does not link to its own directory.
 * @internal
 */
export const homepageProblems =
  (dirname: (name: string) => string) =>
  ({ entry, source, manifest }: PublishedFile): readonly Problem[] =>
    pipe(
      Option.some(dirname(entry.name)),
      Option.filter((directory) => directory !== ROOT_DIRECTORY),
      Option.map((directory) => messagesOf(manifest, directory)),
      Option.getOrElse((): readonly string[] => []),
      Arr.map((message) =>
        problemAtIndex(RULE)(entry.file, source)(firstKeyIndex(source), message),
      ),
    );
