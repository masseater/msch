import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import type { namesIn } from "@r_masseater/kestrion";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { scanText } from "#/scanned-files.ts";
import type { Listed } from "#/scanned-files.ts";
import { positionOf } from "#/text-position.ts";
import { workspaceManifest } from "#/workspace/index.ts";

import {
  entryOffsetIn,
  fieldsOf,
  manifestOffsetIn,
  manifestSpecifiers,
  specifiedIn,
} from "./specifiers.ts";
import type { Fields, Specified } from "./specifiers.ts";

type DependencySection = Parameters<typeof namesIn>[1][number];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.scan-specifiers.workspace-file */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.scan-specifiers.one */
const ONE = 1;

/** @hime5 msch.scan-specifiers.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.scan-specifiers.options */
export interface SpecifierScan {
  readonly rule: RuleName;
  readonly matches: (specifier: string, name: string) => boolean;
  readonly message: (entry: Specified) => string;
  readonly includeOverrides?: boolean;
  readonly sections?: readonly DependencySection[];
  readonly includeCatalogs?: boolean;
}

const problemsFor =
  (scan: SpecifierScan, file: string, source: string) =>
  (offsetOf: (found: Specified) => number) =>
  (found: readonly Specified[]): readonly Problem[] =>
    pipe(
      found,
      Arr.filter(({ name, specifier }) => scan.matches(specifier, name)),
      Arr.map((entry): Problem => ({
        file,
        ...positionOf(source)(offsetOf(entry)),
        rule: scan.rule,
        message: scan.message(entry),
      })),
    );

const workspaceSpecifiers = (settings: Fields, includeOverrides: boolean): readonly Specified[] => {
  const base = [
    ...specifiedIn(settings["catalog"]),
    ...pipe(fieldsOf(settings["catalogs"]), Rec.values, Arr.flatMap(specifiedIn)),
  ];
  if (includeOverrides) {
    return [...base, ...specifiedIn(settings["overrides"])];
  }
  return base;
};

const workspaceProblems = Effect.fn(function* workspaceProblems(root: string, scan: SpecifierScan) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, WORKSPACE_FILE);
  const settings = yield* workspaceManifest(root);
  const source = yield* files.readFile(file);
  return pipe(
    Option.all({ settings, source }),
    Option.map(({ settings: held, source: text }) =>
      problemsFor(scan, file, text)(({ name }) => entryOffsetIn(text)(name))(
        workspaceSpecifiers(fieldsOf(held), scan.includeOverrides === true),
      ),
    ),
    Option.getOrElse((): readonly Problem[] => []),
  );
});

const onlySectionOf = ({ sections }: SpecifierScan): Option.Option<DependencySection> =>
  pipe(
    Option.fromUndefinedOr(sections),
    Option.filter((held) => held.length === ONE),
    Option.flatMap(Arr.head),
  );

export const scanDependencySpecifiers = Effect.fn(function* scanDependencySpecifiers(
  root: string,
  scan: SpecifierScan,
) {
  const files = yield* RepositoryFiles;
  const manifests = yield* files.matchingFiles(root, [
    `:(glob)**/${PACKAGE_JSON_FILE}`,
    ...EXCLUDED,
  ]);
  const listed = pipe(
    manifests,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
  const fromManifests = yield* scanText(listed, (entry, source) =>
    problemsFor(scan, entry.file, source)(manifestOffsetIn(source, onlySectionOf(scan)))(
      manifestSpecifiers(source, scan.sections),
    ),
  );
  if (scan.includeCatalogs === false) {
    return fromManifests;
  }
  const fromWorkspace = yield* workspaceProblems(root, scan);
  return [...fromManifests, ...fromWorkspace];
});
