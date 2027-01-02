import { MARKDOWN_EXTENSION, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { publicEntriesOf } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { isTest } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Entry = ReturnType<typeof publicEntriesOf>[number];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.export-callers.export-rule */
const EXPORT_RULE: RuleName = "uncalled-export";

/** @hime5 msch.export-callers.separator */
const SEPARATOR = "/";

/** @hime5 msch.export-callers.specifier-ends */
const SPECIFIER_ENDS = ['"', "'", "`", "\\", "?"];

/** @hime5 msch.export-callers.jsx-runtime */
const JSX_RUNTIME_SUFFIXES = ["/jsx-runtime", "/jsx-dev-runtime"] as const;

/** @hime5 msch.export-callers.jsx-import-source */
const JSX_IMPORT_SOURCE = "jsxImportSource";

/** @hime5 msch.export-callers.document */
const DOCUMENT_EXTENSIONS: ReadonlySet<string> = new Set([MARKDOWN_EXTENSION, ".mdx"]);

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

/** @hime5 msch.export-callers.start */
const START = 0;

const jsxSourceOf = (specifier: string): Option.Option<string> =>
  pipe(
    JSX_RUNTIME_SUFFIXES,
    Arr.findFirst((suffix) => Str.endsWith(suffix)(specifier)),
    Option.map((suffix) => Str.slice(START, specifier.length - suffix.length)(specifier)),
    Option.filter(Str.isNonEmpty),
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
  (prefix: string, targets: Entry["targets"]) =>
  ({ file, text }: TextFile): boolean =>
    DOCUMENT_EXTENSIONS.has(extname(file)) &&
    !Str.startsWith(prefix)(file) &&
    pipe(
      targets,
      Arr.some((target) => Str.includes(`${prefix}${target.file}`)(text)),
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
    publicEntriesOf(manifest),
    Arr.filter((entry) => !pipe(callersOf(entry.specifier), Arr.some(calls(prefix, entry)))),
    Arr.map(({ specifier }) =>
      problemInFile(EXPORT_RULE)(
        join(root, directory, PACKAGE_JSON_FILE),
        `${specifier} ${EXPORT_MESSAGE}`,
      ),
    ),
  );
};
