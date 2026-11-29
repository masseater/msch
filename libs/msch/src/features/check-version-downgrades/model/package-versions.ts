import { DEPENDENCY_SECTIONS, namesIn } from "@r_masseater/masseater-utils/kestrion";
import {
  decodePackageJson,
  decodeVersionedPackageJson,
} from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

import { baseName, baseRevision } from "#/shared/lib/base-revision.ts";
import { manifestTexts } from "#/shared/lib/manifest-texts.ts";
import type { ManifestText } from "#/shared/lib/manifest-texts.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "unbumped-package";
const UNSHIPPED =
  /(?:\.test\.[\w.]+$|(?:^|\/)(?:fixtures|__tests__|tests?)\/|(?:^|\/)(?:AGENTS|CLAUDE|CHANGELOG)\.md$)/u;
const UNVERSIONED = "0.0.0";
const FIRST_LINE = 1;
const FIRST_COLUMN = 1;
const READ_CONCURRENCY = 16;

interface Package {
  readonly file: string;
  readonly directory: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly depends: readonly string[];
}

interface Hidden {
  readonly directory: string;
  readonly depends: readonly string[];
}

type HiddenPackages = ReadonlyMap<string, Hidden>;

const LAST_SEGMENT = /[^/]*$/u;

const directoryOf = (file: string): string => Str.replace(LAST_SEGMENT, "")(file);

const packageAt = (file: string, text: string): Option.Option<Package> =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.filter(({ private: hidden, version }) => hidden !== true && version !== UNVERSIONED),
    Option.map((manifest): Package => ({
      file,
      directory: directoryOf(file),
      name: manifest.name,
      version: manifest.version,
      text,
      depends: namesIn(manifest, DEPENDENCY_SECTIONS),
    })),
  );

const hiddenAt = (file: string, text: string): Option.Option<readonly [string, Hidden]> =>
  pipe(
    decodePackageJson(text),
    Option.filter((manifest) => manifest.private === true),
    Option.flatMap((manifest) =>
      Option.map(Option.fromUndefinedOr(manifest.name), (name): readonly [string, Hidden] => [
        name,
        { directory: directoryOf(file), depends: namesIn(manifest, DEPENDENCY_SECTIONS) },
      ]),
    ),
  );

const visit = (
  hidden: HiddenPackages,
  seen: ReadonlySet<string>,
  name: string,
): ReadonlySet<string> => {
  if (seen.has(name)) {
    return seen;
  }
  return Option.match(Option.fromUndefinedOr(hidden.get(name)), {
    onNone: () => seen,
    onSome: (found) => {
      const added: ReadonlySet<string> = new Set([...seen, name]);
      return Arr.reduce(found.depends, added, (next, dependency) =>
        visit(hidden, next, dependency),
      );
    },
  });
};

const bundledBy = (hidden: HiddenPackages, depends: readonly string[]): readonly string[] => [
  ...Arr.reduce(depends, new Set<string>() as ReadonlySet<string>, (seen, name) =>
    visit(hidden, seen, name),
  ),
];

const hiddenPackagesIn = (manifests: readonly ManifestText[]): HiddenPackages =>
  new Map(
    pipe(
      manifests,
      Arr.flatMap(({ file, text }) => Option.toArray(hiddenAt(file, text))),
    ),
  );

const versionAt = (name: string, text: Option.Option<string>): Option.Option<string> =>
  pipe(
    text,
    Option.flatMap(decodeVersionedPackageJson),
    Option.filter((manifest) => manifest.name === name),
    Option.map(({ version }) => version),
    Option.filter((version) => semver.valid(version) !== null),
  );

const versionLine = (text: string): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes('"version"')(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

const shippedChange = (directory: string, changed: readonly string[]): boolean =>
  pipe(
    changed,
    Arr.some((name) => Str.startsWith(directory)(name) && !UNSHIPPED.test(name)),
  );

const higher = (left: string, right: string): string => {
  if (semver.gt(right, left)) {
    return right;
  }
  return left;
};

const floorOf = (versions: readonly Option.Option<string>[]): Option.Option<string> => {
  let floor = Option.none<string>();
  for (const version of Arr.getSomes(versions)) {
    floor = Option.match(floor, {
      onNone: () => Option.some(version),
      onSome: (lowest) => Option.some(higher(version, lowest)),
    });
  }
  return floor;
};

const changedPart = (
  hidden: HiddenPackages,
  changed: readonly string[],
  pack: Package,
): Option.Option<string> => {
  if (shippedChange(pack.directory, changed)) {
    return Option.some(pack.name);
  }
  return pipe(
    bundledBy(hidden, pack.depends),
    Arr.findFirst((name) =>
      Option.exists(Option.fromUndefinedOr(hidden.get(name)), ({ directory }) =>
        shippedChange(directory, changed),
      ),
    ),
    Option.map((name) => `${name}, which ${pack.name} bundles,`),
  );
};

const message = ({ name, version }: Package, part: string, floor: string): string =>
  `${part} changed, but the version of ${name}, ${version}, is not above ${floor}, the version of the base or of main. Another change may already publish ${floor}. Bump the version above ${floor}.`;

/** @internal */
export const checkPackageVersions = Effect.fn("checkPackageVersions")(
  function* checkPackageVersions(root: string) {
    const files = yield* RepositoryFiles;
    const base = yield* baseRevision(root);
    if (Option.isNone(base)) {
      return [];
    }
    const tip = yield* baseName;
    const changed = yield* files.changedFiles(root, base.value);
    const manifests = yield* manifestTexts(root);
    const hidden = hiddenPackagesIn(manifests);
    const found = yield* Effect.forEach(
      pipe(
        manifests,
        Arr.flatMap(({ file, text }) => Option.toArray(packageAt(file, text))),
        Arr.flatMap((pack) =>
          pipe(
            changedPart(hidden, changed, pack),
            Option.map((part) => ({ pack, part })),
            Option.toArray,
          ),
        ),
      ),
      ({ pack, part }) =>
        Effect.gen(function* compare() {
          const before = yield* files.readAtRevision(root, base.value, pack.file);
          const claimed = yield* files.readAtRevision(root, tip, pack.file);
          const floor = floorOf([versionAt(pack.name, before), versionAt(pack.name, claimed)]);
          return pipe(
            floor,
            Option.filter((lowest) => !semver.gt(pack.version, lowest)),
            Option.map((lowest): Problem => ({
              file: files.join(root, pack.file),
              line: versionLine(pack.text),
              column: FIRST_COLUMN,
              rule: RULE,
              message: message(pack, part, lowest),
            })),
            Option.toArray,
          );
        }),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
