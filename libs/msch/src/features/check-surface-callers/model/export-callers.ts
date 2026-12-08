import { PACKAGE_JSON_FILE, exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { isTest } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";

/**
 * Rule name under which package subpaths nothing imports are reported.
 * @hime5 msch.export-callers.export-rule
 */
const EXPORT_RULE: RuleName = "uncalled-export";

/**
 * Path separator joining a package directory to the files inside it.
 * @hime5 msch.export-callers.separator
 */
const SEPARATOR = "/";

/**
 * Named regex group holding the package of a JSX runtime specifier.
 * @hime5 msch.export-callers.name-group
 */
const NAME_GROUP = "name";

/**
 * Export key of a package's main entry, replaced by the package name to form its specifier.
 * @hime5 msch.export-callers.root-subpath
 */
const ROOT_SUBPATH = ".";

/**
 * Export of the package manifest itself, which tools read and so is never reported.
 * @hime5 msch.export-callers.manifest-subpath
 */
const MANIFEST_SUBPATH = "./package.json";

/**
 * Pattern character marking export keys that cover many files, which are not checked.
 * @hime5 msch.export-callers.wildcard
 */
const WILDCARD = "*";

/**
 * Characters that may follow a specifier in source, so a match on a longer specifier is not
 * mistaken for a use.
 * @hime5 msch.export-callers.specifier-ends
 */
const SPECIFIER_ENDS = ['"', "'", "`", "\\", "?"];

/**
 * Matches package manifests, which do not count as importing their own package.
 * @hime5 msch.export-callers.manifest
 */
const MANIFEST = /(?:^|\/)package\.json$/u;

/**
 * Matches a JSX runtime subpath and captures the package it belongs to.
 * @hime5 msch.export-callers.jsx-runtime
 */
const JSX_RUNTIME = /^(?<name>.+)\/jsx(?:-dev)?-runtime$/u;

/**
 * Compiler option through which a file uses a package's JSX runtime without importing it.
 * @hime5 msch.export-callers.jsx-import-source
 */
const JSX_IMPORT_SOURCE = "jsxImportSource";

/**
 * Matches the leading dot segment of an export target, stripped to compare it with links in
 * documents.
 * @hime5 msch.export-callers.relative
 */
const RELATIVE = /^\.\//u;

/**
 * Matches Markdown and MDX documents, which may use an export by linking its file.
 * @hime5 msch.export-callers.document
 */
const DOCUMENT = /\.mdx?$/u;

/**
 * Explains why an export nothing imports must be deleted or put to use, since fallow never reports
 * unused entry exports.
 * @hime5 msch.export-callers.export-message
 */
const EXPORT_MESSAGE =
  "is exported, and nothing imports it. Every name that code outside a package can use exists only while something uses it, and fallow never reports what an entry exports as unused. Delete the subpath, or import it from the code that needs it.";
/**
 * A workspace package whose exports are checked, with its directory and manifest.
 * @internal
 */
export interface Owner {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/** One package export, as the specifier callers write and the files it points at. */
interface Entry {
  readonly specifier: string;
  readonly targets: readonly string[];
}

/**
 * Lists a package's exact export subpaths as specifiers, skipping the manifest and wildcard
 * entries.
 */
const entriesOf = ({ name, exports }: PackageJson): readonly Entry[] =>
  pipe(
    Option.fromUndefinedOr(name),
    Option.filter(() => Predicate.isNotUndefined(exports)),
    Option.map((own) =>
      pipe(
        exportEntriesOf(exports),
        Arr.filter(([subpath]) => subpath !== MANIFEST_SUBPATH && !Str.includes(WILDCARD)(subpath)),
        Arr.map(([subpath, held]): Entry => ({
          specifier: Str.replace(ROOT_SUBPATH, own)(subpath),
          targets: pipe(targetsIn(held), Arr.map(Str.replace(RELATIVE, ""))),
        })),
      ),
    ),
    Option.getOrElse((): readonly Entry[] => []),
  );

/** Tells whether a file mentions a specifier followed by a delimiter. */
const names =
  (specifier: string) =>
  ({ text }: TextFile): boolean =>
    pipe(
      SPECIFIER_ENDS,
      Arr.some((end) => Str.includes(`${specifier}${end}`)(text)),
    );

/**
 * Tells whether a file uses a JSX runtime export by setting its package as the JSX import source.
 */
const setsJsxSource =
  (specifier: string) =>
  (file: TextFile): boolean =>
    pipe(
      Str.match(JSX_RUNTIME)(specifier),
      Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
      Option.flatMap(Rec.get(NAME_GROUP)),
      Option.exists((source) => Str.includes(JSX_IMPORT_SOURCE)(file.text) && names(source)(file)),
    );

/** Tells whether a document outside the package links a file an export points at. */
const linksTarget =
  (prefix: string, targets: readonly string[]) =>
  ({ file, text }: TextFile): boolean =>
    DOCUMENT.test(file) &&
    !Str.startsWith(prefix)(file) &&
    pipe(
      targets,
      Arr.some((target) => Str.includes(`${prefix}${target}`)(text)),
    );

/** Tells whether a file uses an export by import, JSX source or document link. */
const calls =
  (prefix: string, { specifier, targets }: Entry) =>
  (file: TextFile): boolean =>
    names(specifier)(file) || setsJsxSource(specifier)(file) || linksTarget(prefix, targets)(file);

/**
 * Reports each export of a package that no file outside its own tests uses.
 * @internal
 */
export const exportProblems = ({
  root,
  join,
  corpus,
  owner: { directory, manifest },
}: Readonly<{
  root: string;
  join: (...segments: readonly string[]) => string;
  corpus: readonly TextFile[];
  owner: Owner;
}>): readonly Problem[] => {
  const prefix = `${directory}${SEPARATOR}`;
  const ownTest = (text: TextFile): boolean => Str.startsWith(prefix)(text.file) && isTest(text);
  const callersOf = (specifier: string): readonly TextFile[] =>
    pipe(
      corpus,
      Arr.filter(({ file }) => specifier !== manifest.name || !MANIFEST.test(file)),
      Arr.filter((text) => !ownTest(text)),
    );
  return pipe(
    entriesOf(manifest),
    Arr.filter((entry) => !pipe(callersOf(entry.specifier), Arr.some(calls(prefix, entry)))),
    Arr.map(({ specifier }) =>
      problemInFile(EXPORT_RULE)(
        join(root, directory, PACKAGE_JSON_FILE),
        `${specifier} ${EXPORT_MESSAGE}`,
      ),
    ),
  );
};
