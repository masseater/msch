import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Option, pipe } from "effect";
import { basename, dirname } from "pathe";

import { unscopedBase } from "./package-scope.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.package-directory.rule */
const RULE: RuleName = "package-directory";

/** @hime5 msch.package-directory.start */
const START = 0;

/** @hime5 msch.package-directory.root */
const ROOT = ".";

const directoryOf = (manifest: string): Option.Option<string> =>
  pipe(
    Option.some(dirname(manifest)),
    Option.filter((directory) => directory !== ROOT),
    Option.map((directory) => basename(directory)),
  );

const messageFor = (name: string, directory: string): string =>
  `"${name}" is published from the directory ${directory}, so the name people find on npm and the directory they open in this repository differ. Rename the directory to ${unscopedBase(name)}, or rename the package after the directory.`;

/** @internal */
export const directoryProblems = ({ entry, source, manifest }: PublishedFile): readonly Problem[] =>
  pipe(
    Option.all({
      name: Option.fromUndefinedOr(manifest.name),
      directory: directoryOf(entry.name),
    }),
    Option.filter(({ name, directory }) => unscopedBase(name) !== directory),
    Option.map(({ name, directory }) =>
      problemAtIndex(RULE)(entry.file, source)(START, messageFor(name, directory)),
    ),
    Option.toArray,
  );
