import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { stringsIn, toPosix } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/** @hime5 msch.subpath-imports.start */
const START = 0;

/** @hime5 msch.subpath-imports.wildcard */
const WILDCARD = "*";

/** @hime5 msch.subpath-imports.wildcard-length */
const WILDCARD_LENGTH = WILDCARD.length;

/** @hime5 msch.subpath-imports.dot-slash */
const DOT_SLASH = "./";

/** @hime5 msch.subpath-imports.manifest */
interface SubpathManifest {
  readonly imports: readonly (readonly [string, string])[];
  readonly extraEntries: readonly string[];
}

/** @hime5 msch.subpath-imports.empty-imports */
const EMPTY_IMPORTS: readonly (readonly [string, string])[] = [];

/** @hime5 msch.subpath-imports.empty-manifest */
const EMPTY_MANIFEST: SubpathManifest = { imports: EMPTY_IMPORTS, extraEntries: [] };

export const stripLeadingDotSlash = (value: string): string => {
  const posix = toPosix(value);
  if (Str.startsWith(DOT_SLASH)(posix)) {
    return Str.slice(DOT_SLASH.length)(posix);
  }
  return posix;
};

const entryPatternsIn = (exportsField: unknown): readonly string[] =>
  pipe(stringsIn(exportsField), Arr.filter(Str.includes(WILDCARD)), Arr.map(stripLeadingDotSlash));

export const filesOfEntry =
  (productionFiles: readonly string[]) =>
  (entry: string): readonly string[] => {
    const [before, ...rest] = Str.split(WILDCARD)(entry);
    if (Arr.isReadonlyArrayEmpty(rest)) {
      return [entry];
    }
    const after = Arr.join(rest, WILDCARD);
    return pipe(
      productionFiles,
      Arr.filter(
        (file) =>
          file.length > before.length + after.length &&
          Str.startsWith(before)(file) &&
          Str.endsWith(after)(file),
      ),
    );
  };

const parseWildcardImport = ([pattern, target]: readonly [string, unknown]): Option.Option<
  readonly [string, string]
> => {
  if (
    !Predicate.isString(target) ||
    !Str.endsWith(WILDCARD)(pattern) ||
    !Str.endsWith(WILDCARD)(target)
  ) {
    return Option.none();
  }
  const keyPrefix = Str.slice(START, pattern.length - WILDCARD_LENGTH)(pattern);
  const targetPrefix = stripLeadingDotSlash(
    Str.slice(START, target.length - WILDCARD_LENGTH)(target),
  );
  return Option.some([keyPrefix, targetPrefix] as const);
};

const parseSubpathMap = (rawImports: unknown): readonly (readonly [string, string])[] => {
  if (!Predicate.isReadonlyObject(rawImports)) {
    return EMPTY_IMPORTS;
  }
  return pipe(Rec.toEntries(rawImports), Arr.map(parseWildcardImport), Arr.getSomes);
};

export const readSubpathImports = Effect.fn(function* readSubpathImports(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  const parsed = pipe(text, Option.flatMap(decodePackageJson));
  if (Option.isNone(parsed)) {
    return EMPTY_MANIFEST;
  }
  const { main, exports: exported, imports: rawImports } = parsed.value;
  const mainEntry = pipe(
    Option.fromNullishOr(main),
    Option.filter(Predicate.isString),
    Option.map(stripLeadingDotSlash),
    Option.toArray,
  );
  return {
    imports: parseSubpathMap(rawImports),
    extraEntries: [...mainEntry, ...entryPatternsIn(exported)],
  };
});
