import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { Array as Arr, Effect, HashMap, Option, Result, String as Str, pipe } from "effect";
import semver from "semver";

import { comparedBase } from "#/base-revision.ts";
import { manifestTexts } from "#/manifest-texts.ts";
import { isOwnPackage, packageRoutes } from "#/package-routes.ts";
import type { PackageRoutes } from "#/package-routes.ts";
import { DEPENDENCY_SECTION, fieldsOf, namedCatalogsOf, specifiedIn } from "#/package/index.ts";
import type { Specified } from "#/package/index.ts";
import { workspaceManifest } from "#/workspace/index.ts";

import { versionsOnNpm } from "./npm-versions.ts";
import type { LookedUp } from "./npm-versions.ts";
import { heldAt, settledRevision } from "./overdue.ts";

/** @hime5 msch.published-dependencies.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.published-dependencies.catalog-protocol */
const CATALOG_PROTOCOL = "catalog:";

/** @hime5 msch.published-dependencies.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.published-dependencies.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.published-dependencies.read-concurrency */
const READ_CONCURRENCY = 16;

const SECTIONS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.optionalDependencies,
] as const;

/**
 * @hime5 msch.published-dependencies.missing-version
 * @internal
 */
export interface MissingVersion {
  readonly file: string;
  readonly line: number;
  readonly dependency: string;
  readonly reason: string;
}

/** @hime5 msch.published-dependencies.package */
interface Package {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly specified: readonly Specified[];
}

const packageAt = (file: string, text: string): Option.Option<Package> =>
  pipe(
    decodePackageJson(text),
    Option.filter((manifest) => manifest.private !== true),
    Option.flatMap((manifest) =>
      Option.all({
        name: Option.fromUndefinedOr(manifest.name),
        version: Option.fromUndefinedOr(manifest.version),
      }).pipe(
        Option.filter(({ version }) => version !== UNVERSIONED),
        Option.map(({ name, version }): Package => ({
          file,
          name,
          version,
          text,
          specified: pipe(
            SECTIONS,
            Arr.flatMap((section) => specifiedIn(manifest[section])),
          ),
        })),
      ),
    ),
  );

const catalogRanges = (
  settings: Option.Option<Readonly<Record<string, unknown>>>,
): HashMap.HashMap<string, string> =>
  pipe(
    settings,
    Option.map((found) => [
      ...pipe(
        specifiedIn(found["catalog"]),
        Arr.map(({ name, specifier }) => [name, specifier] as const),
      ),
      ...pipe(
        namedCatalogsOf(found),
        Arr.flatMap(([, held]) => specifiedIn(held)),
        Arr.map(({ name, specifier }) => [name, specifier] as const),
      ),
    ]),
    Option.getOrElse((): readonly (readonly [string, string])[] => []),
    HashMap.fromIterable,
  );

const lineOf = (text: string, dependency: string): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes(`"${dependency}"`)(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

/** @hime5 msch.published-dependencies.wanted */
interface Wanted {
  readonly owner: Package;
  readonly name: string;
  readonly range: string;
  readonly sibling: Option.Option<Package>;
}

const rangeOf = (
  catalog: HashMap.HashMap<string, string>,
  { name, specifier }: Specified,
): Option.Option<string> => {
  if (Str.startsWith(CATALOG_PROTOCOL)(specifier)) {
    return HashMap.get(catalog, name);
  }
  return Option.some(specifier);
};

const siblingWanted =
  (siblings: HashMap.HashMap<string, Package>, owner: Package) =>
  ({ name }: Specified): readonly Wanted[] =>
    pipe(
      HashMap.get(siblings, name),
      Option.map((sibling): Wanted => ({
        owner,
        name,
        range: sibling.version,
        sibling: Option.some(sibling),
      })),
      Option.toArray,
    );

/** @hime5 msch.published-dependencies.sources */
interface Sources {
  readonly siblings: HashMap.HashMap<string, Package>;
  readonly catalog: HashMap.HashMap<string, string>;
  readonly routes: PackageRoutes;
}

const registryWanted =
  ({ siblings, catalog, routes }: Sources, owner: Package) =>
  (specified: Specified): readonly Wanted[] =>
    pipe(
      Option.liftPredicate(specified, ({ name }) => isOwnPackage(routes)(name)),
      Option.flatMap((own) => rangeOf(catalog, own)),
      Option.map((range): Wanted => ({
        owner,
        name: specified.name,
        range,
        sibling: pipe(
          HashMap.get(siblings, specified.name),
          Option.filter(({ version }) => semver.satisfies(version, range)),
        ),
      })),
      Option.toArray,
    );

const wantedBy =
  (sources: Sources) =>
  (owner: Package): readonly Wanted[] =>
    pipe(
      owner.specified,
      Arr.flatMap((specified) => {
        if (Str.startsWith(WORKSPACE_PROTOCOL)(specified.specifier)) {
          return siblingWanted(sources.siblings, owner)(specified);
        }
        return registryWanted(sources, owner)(specified);
      }),
    );

const reasonOf = (sibling: Option.Option<Package>): string =>
  Option.match(sibling, {
    onNone: () => "is not on npm. Publish it first, or lower the range to a version that is.",
    onSome: ({ file }) =>
      `is still not on npm two hours after ${file} reached main. Read the failed publish run for it.`,
  });

const reasonAgainst =
  ({ range, sibling }: Wanted) =>
  (looked: LookedUp): Option.Option<string> => {
    if (Result.isFailure(looked)) {
      return Option.some(
        `could not be checked (${looked.failure.message}). Check it by hand or rerun where npm is reachable.`,
      );
    }
    if (semver.maxSatisfying([...looked.success], range) === null) {
      return pipe(sibling, reasonOf, Option.some);
    }
    return Option.none();
  };

const missingIn =
  (known: HashMap.HashMap<string, LookedUp>) =>
  (wanted: Wanted): readonly MissingVersion[] =>
    pipe(
      HashMap.get(known, wanted.name),
      Option.flatMap(reasonAgainst(wanted)),
      Option.map((reason): MissingVersion => ({
        file: wanted.owner.file,
        line: lineOf(wanted.owner.text, wanted.name),
        dependency: `${wanted.name}@${wanted.range}`,
        reason,
      })),
      Option.toArray,
    );

const wantedIn = Effect.fn(function* wantedIn(root: string) {
  const manifests = yield* manifestTexts(root);
  const packages = pipe(
    manifests,
    Arr.flatMap(({ file, text }) => Option.toArray(packageAt(file, text))),
  );
  const siblings = HashMap.fromIterable(
    pipe(
      packages,
      Arr.map((found) => [found.name, found] as const),
    ),
  );
  const settings = yield* workspaceManifest(root);
  const catalog = catalogRanges(pipe(settings, Option.map(fieldsOf)));
  const routes = yield* packageRoutes(root);
  return pipe(packages, Arr.flatMap(wantedBy({ siblings, catalog, routes })));
});

/**
 * @hime5 msch.published-dependencies.reach
 * @internal
 */
export type Reach = "change" | "landed";

const settledRevisions = Effect.fn(function* settledRevisions(root: string) {
  const base = yield* comparedBase(root);
  if (Option.isNone(base)) {
    return Option.none();
  }
  const { name: tip } = base.value;
  const settled = yield* settledRevision(root, tip);
  return pipe(
    settled,
    Option.map((revision) => [tip, revision]),
  );
});

const landedAmong = Effect.fn(function* landedAmong(root: string, wanted: readonly Wanted[]) {
  if (Arr.isReadonlyArrayEmpty(wanted)) {
    return [];
  }
  const revisions = yield* settledRevisions(root);
  if (Option.isNone(revisions)) {
    return [];
  }
  return yield* Effect.filter(
    wanted,
    ({ sibling }) =>
      Option.match(sibling, {
        onNone: () => Effect.succeed(false),
        onSome: (landed) => heldAt(root, revisions.value, landed),
      }),
    { concurrency: READ_CONCURRENCY },
  );
});

const dueAmong = Effect.fn(function* dueAmong(
  root: string,
  reach: Reach,
  wanted: readonly Wanted[],
) {
  if (reach === "change") {
    return pipe(
      wanted,
      Arr.filter(({ sibling }) => Option.isNone(sibling)),
    );
  }
  return yield* landedAmong(
    root,
    pipe(
      wanted,
      Arr.filter(({ sibling }) => Option.isSome(sibling)),
    ),
  );
});

/** @internal */
export const missingVersions = Effect.fn(function* missingVersions(root: string, reach: Reach) {
  const wanted = yield* wantedIn(root);
  const due = yield* dueAmong(root, reach, wanted);
  const known = yield* versionsOnNpm(
    pipe(
      due,
      Arr.map(({ name }) => name),
    ),
  );
  return pipe(due, Arr.flatMap(missingIn(known)));
});
