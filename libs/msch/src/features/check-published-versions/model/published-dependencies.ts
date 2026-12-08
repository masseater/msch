import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Effect,
  HashMap,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient } from "effect/http";
import semver from "semver";

import { baseName } from "#/shared/lib/base-revision.ts";
import { manifestTexts } from "#/shared/lib/manifest-texts.ts";
import { abbreviatedPackument, isOwnPackage, packageRoutes } from "#/shared/lib/package-routes.ts";
import type { PackageRoutes } from "#/shared/lib/package-routes.ts";
import { fieldsOf, namedCatalogsOf, specifiedIn } from "#/shared/package/index.ts";
import type { Specified } from "#/shared/package/index.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

import { overdue } from "./overdue.ts";
import type { Due } from "./overdue.ts";

/**
 * Prefix of a dependency on a workspace of the same repository.
 * @hime5 msch.published-dependencies.workspace-protocol
 */
const WORKSPACE_PROTOCOL = "workspace:";

/**
 * Prefix of a dependency whose range the pnpm catalog holds.
 * @hime5 msch.published-dependencies.catalog-protocol
 */
const CATALOG_PROTOCOL = "catalog:";

/**
 * Version of a package that is never published.
 * @hime5 msch.published-dependencies.unversioned
 */
const UNVERSIONED = "0.0.0";

/**
 * Line a finding points at when the dependency is not found in the manifest text.
 * @hime5 msch.published-dependencies.first-line
 */
const FIRST_LINE = 1;

/**
 * How many manifests and git histories are read at once.
 * @hime5 msch.published-dependencies.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * How many registry lookups run at once.
 * @hime5 msch.published-dependencies.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * Manifest sections whose packages an installer fetches from npm.
 * @hime5 msch.published-dependencies.sections
 */
const SECTIONS = ["dependencies", "optionalDependencies"] as const;

/**
 * A dependency of a published package whose range no version on npm satisfies.
 * @internal
 */
export interface MissingVersion {
  readonly file: string;
  readonly line: number;
  readonly dependency: string;
  readonly reason: string;
}

/** Part of an npm registry document that lists the published versions. */
const Packument = Schema.Struct({ versions: Schema.Record(Schema.String, Schema.Unknown) });

/** A publishable package of the repository with the dependencies its manifest declares. */
interface Package {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly specified: readonly Specified[];
}

/** Reads a manifest into a publishable package, leaving out private and unversioned ones. */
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

/**
 * Registry status of a package that exists.
 * @hime5 msch.published-dependencies.status-ok
 */
const OK = 200;

/**
 * Registry status of a package that was never published.
 * @hime5 msch.published-dependencies.status-not-found
 */
const NOT_FOUND = 404;

/** Published versions of a package, or none when the registry could not tell. */
type Versions = Effect.Effect<Option.Option<readonly string[]>, unknown>;

/** Reads the published versions out of a registry response. */
const versionsIn = (response: HttpClientResponse.HttpClientResponse): Versions => {
  if (response.status === OK) {
    return HttpClientResponse.schemaBodyJson(Packument)(response).pipe(
      Effect.map(({ versions }) => Option.some(Rec.keys(versions))),
    );
  }
  if (response.status === NOT_FOUND) {
    return Effect.succeedSome<readonly string[]>([]);
  }
  return Effect.succeedNone;
};

/** Looks up the published versions of a package, treating a failed lookup as unknown. */
const publishedVersions = (
  name: string,
): Effect.Effect<Option.Option<readonly string[]>, never, HttpClient.HttpClient> =>
  abbreviatedPackument(name).pipe(
    Effect.flatMap(versionsIn),
    Effect.orElseSucceed(() => Option.none<readonly string[]>()),
  );

/** Reads the ranges of the default and named pnpm catalogs. */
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

/** Finds the manifest line that names a dependency. */
const lineOf = (text: string, dependency: string): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes(`"${dependency}"`)(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

/** A dependency range that must be on npm before its owner can be installed. */
interface Wanted {
  readonly owner: Package;
  readonly name: string;
  readonly range: string;
  readonly sibling: Option.Option<Package>;
}

/** Resolves the range of a dependency, looking catalog references up in the catalog. */
const rangeOf = (
  catalog: HashMap.HashMap<string, string>,
  { name, specifier }: Specified,
): Option.Option<string> => {
  if (Str.startsWith(CATALOG_PROTOCOL)(specifier)) {
    return HashMap.get(catalog, name);
  }
  return Option.some(specifier);
};

/** Requires the current version of a workspace sibling that a package depends on. */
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

/**
 * What resolves the ranges of a package: its siblings, the catalog and which packages are the
 * owner's.
 */
interface Sources {
  readonly siblings: HashMap.HashMap<string, Package>;
  readonly catalog: HashMap.HashMap<string, string>;
  readonly routes: PackageRoutes;
}

/** Requires the range of an owner's package that is taken from npm rather than the workspace. */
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

/** Lists the ranges that one package needs on npm. */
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

/** Looks up each wanted package on npm once. */
const lookupsOf = (
  wanted: readonly Wanted[],
): Effect.Effect<
  HashMap.HashMap<string, Option.Option<readonly string[]>>,
  never,
  HttpClient.HttpClient
> =>
  pipe(
    wanted,
    Arr.map(({ name }) => name),
    Arr.dedupe,
    (names) =>
      Effect.forEach(
        names,
        (name) => Effect.map(publishedVersions(name), (found) => [name, found] as const),
        { concurrency: LOOKUP_CONCURRENCY },
      ),
    Effect.map(HashMap.fromIterable),
  );

/**
 * Explains why a range is missing: never published, or still missing after its sibling reached
 * main.
 */
const reasonOf = (sibling: Option.Option<Package>): string =>
  Option.match(sibling, {
    onNone: () => "is not on npm. Publish it first, or lower the range to a version that is.",
    onSome: ({ file }) =>
      `is still not on npm two hours after ${file} reached main. Read the failed publish run for it.`,
  });

/** Reports the wanted ranges that no published version satisfies. */
const missingIn =
  (known: HashMap.HashMap<string, Option.Option<readonly string[]>>) =>
  ({ owner, name, range, sibling }: Wanted): readonly MissingVersion[] =>
    pipe(
      HashMap.get(known, name),
      Option.flatten,
      Option.filter((published) => semver.maxSatisfying([...published], range) === null),
      Option.map((): MissingVersion => ({
        file: owner.file,
        line: lineOf(owner.text, name),
        dependency: `${name}@${range}`,
        reason: reasonOf(sibling),
      })),
      Option.toArray,
    );

/** Reads every publishable package of the repository and the ranges each one needs on npm. */
const wantedIn = Effect.fn("wantedIn")(function* wantedIn(root: string) {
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
 * Whether the check looks at a change before it lands or at what already reached main.
 * @internal
 */
export type Reach = "change" | "landed";

/** Decides whether a wanted range should already be on npm at this point. */
const dueIn = (reach: Reach, due: Due): ReturnType<typeof overdue> => {
  if (Option.isNone(due.sibling)) {
    return Effect.succeed(reach === "change");
  }
  if (reach === "change") {
    return Effect.succeed(false);
  }
  return overdue(due);
};

/**
 * Reports dependency ranges of published packages that npm cannot satisfy yet.
 * @internal
 */
export const missingVersions = Effect.fn("missingVersions")(function* missingVersions(
  root: string,
  reach: Reach,
) {
  const tip = yield* baseName;
  const wanted = yield* wantedIn(root);
  const due = yield* Effect.filter(wanted, ({ sibling }) => dueIn(reach, { root, tip, sibling }), {
    concurrency: READ_CONCURRENCY,
  });
  const known = yield* lookupsOf(due);
  return pipe(due, Arr.flatMap(missingIn(known)));
});
