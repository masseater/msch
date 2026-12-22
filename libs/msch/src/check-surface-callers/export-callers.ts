import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { baseName } from "@r_masseater/quinvaro";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { isTest } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";

/** @hime5 msch.export-callers.export-rule */
const EXPORT_RULE: RuleName = "uncalled-export";

/** @hime5 msch.export-callers.separator */
const SEPARATOR = "/";

/** @hime5 msch.export-callers.root-subpath */
const ROOT_SUBPATH = ".";

/** @hime5 msch.export-callers.manifest-subpath */
const MANIFEST_SUBPATH = "./package.json";

/** @hime5 msch.export-callers.wildcard */
const WILDCARD = "*";

/** @hime5 msch.export-callers.specifier-ends */
const SPECIFIER_ENDS = ['"', "'", "`", "\\", "?"];

/** @hime5 msch.export-callers.jsx-runtime */
const JSX_RUNTIME_SUFFIXES = ["/jsx-runtime", "/jsx-dev-runtime"] as const;

/** @hime5 msch.export-callers.jsx-import-source */
const JSX_IMPORT_SOURCE = "jsxImportSource";

/** @hime5 msch.export-callers.relative */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.export-callers.document */
const DOCUMENT_EXTENSIONS = new Set([".md", ".mdx"]);

/** @hime5 msch.export-callers.export-message */
const EXPORT_MESSAGE =
  "is exported, and nothing imports it. Every name that code outside a package can use exists only while something uses it, and fallow never reports what an entry exports as unused. Delete the subpath, or import it from the code that needs it.";
/**
 * @hime5 msch.export-callers.owner
 * @internal
 */
export interface Owner {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/** @hime5 msch.export-callers.entry */
interface Entry {
  readonly specifier: string;
  readonly targets: readonly string[];
}

/** @hime5 msch.export-callers.start */
const START = 0;

const withoutRelativePrefix = (target: string): string => {
  if (Str.startsWith(RELATIVE_PREFIX)(target)) {
    return Str.slice(RELATIVE_PREFIX.length)(target);
  }
  return target;
};

const jsxSourceOf = (specifier: string): Option.Option<string> =>
  pipe(
    JSX_RUNTIME_SUFFIXES,
    Arr.findFirst((suffix) => Str.endsWith(suffix)(specifier)),
    Option.map((suffix) => Str.slice(START, specifier.length - suffix.length)(specifier)),
    Option.filter(Str.isNonEmpty),
  );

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
          targets: pipe(targetsIn(held), Arr.map(withoutRelativePrefix)),
        })),
      ),
    ),
    Option.getOrElse((): readonly Entry[] => []),
  );

const names =
  (specifier: string) =>
  ({ text }: TextFile): boolean =>
    pipe(
      SPECIFIER_ENDS,
      Arr.some((end) => Str.includes(`${specifier}${end}`)(text)),
    );

const setsJsxSource =
  (specifier: string) =>
  (file: TextFile): boolean =>
    pipe(
      jsxSourceOf(specifier),
      Option.exists((source) => Str.includes(JSX_IMPORT_SOURCE)(file.text) && names(source)(file)),
    );

const linksTarget =
  (prefix: string, targets: readonly string[]) =>
  ({ file, text }: TextFile): boolean =>
    DOCUMENT_EXTENSIONS.has(extname(file)) &&
    !Str.startsWith(prefix)(file) &&
    pipe(
      targets,
      Arr.some((target) => Str.includes(`${prefix}${target}`)(text)),
    );

const calls =
  (prefix: string, { specifier, targets }: Entry) =>
  (file: TextFile): boolean =>
    names(specifier)(file) || setsJsxSource(specifier)(file) || linksTarget(prefix, targets)(file);

/** @internal */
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
      Arr.filter(({ file }) => specifier !== manifest.name || baseName(file) !== PACKAGE_JSON_FILE),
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
