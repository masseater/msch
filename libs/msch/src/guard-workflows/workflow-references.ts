import type { YamlNode } from "@r_masseater/fu4";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { childOf, descend, entriesOf, itemsOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

/** @hime5 msch.workflow-references.root */
const ROOT = ".";

/** @hime5 msch.workflow-references.local */
const LOCAL = "./";

/** @hime5 msch.workflow-references.negation */
const NEGATION = "!";

/** @hime5 msch.workflow-references.separator */
const SEPARATOR = "/";

/** @hime5 msch.workflow-references.line */
const LINE = "\n";

/** @hime5 msch.workflow-references.unresolved-markers */
const UNRESOLVED_MARKERS = ["${{", "$", "{"];

/** @hime5 msch.workflow-references.absolute-markers */
const ABSOLUTE_MARKERS = ["/", "~"];

/** @hime5 msch.workflow-references.file-input-suffix */
const FILE_INPUT_SUFFIX = "-file";

/** @hime5 msch.workflow-references.dependency-path-input */
const DEPENDENCY_PATH_INPUT = "cache-dependency-path";

/** @hime5 msch.workflow-references.filter-keys */
const FILTER_KEYS = ["paths", "paths-ignore"];

/** @hime5 msch.workflow-references.hash-files */
const HASH_FILES = /hashFiles\((?<arguments>[^)]*)\)/gu;

/** @hime5 msch.workflow-references.quoted */
const QUOTED = /'(?<path>[^']*)'/gu;

/** @hime5 msch.workflow-references.script */
const SCRIPT = /^[\w.@/-]+\.(?:ts|mts|cts|sh)$/u;

/** @hime5 msch.workflow-references.token-separator */
const TOKEN_SEPARATOR = /[\s;&|()<>"'`=]+/u;

/** @hime5 msch.workflow-references.action-definitions */
export const ACTION_DEFINITIONS: readonly string[] = ["action.yml", "action.yaml"];

/** @hime5 msch.workflow-references.reference-kind */
export type ReferenceKind = "glob" | "file" | "script" | "directory" | "action";

/** @hime5 msch.workflow-references.workflow-reference */
export interface WorkflowReference extends Located {
  readonly kind: ReferenceKind;
  readonly field: string;
  readonly path: string;
}

/** @hime5 msch.workflow-references.entry */
type Entry = readonly [string, YamlNode];

const containsAny =
  (markers: readonly string[]) =>
  (path: string): boolean =>
    pipe(
      markers,
      Arr.some((marker) => Str.includes(marker)(path)),
    );

const startsWithAny =
  (markers: readonly string[]) =>
  (path: string): boolean =>
    pipe(
      markers,
      Arr.some((marker) => Str.startsWith(marker)(path)),
    );

const isLiteralPath = (path: string): boolean =>
  Str.isNonEmpty(path) &&
  !containsAny(UNRESOLVED_MARKERS)(path) &&
  !startsWithAny(ABSOLUTE_MARKERS)(path);

const withoutLocal = (path: string): string => {
  if (Str.startsWith(LOCAL)(path)) {
    return Str.slice(LOCAL.length)(path);
  }
  return path;
};

const joinPath = (base: string, path: string): string => {
  const relative = withoutLocal(Str.trim(path));
  if (base === ROOT) {
    return relative;
  }
  return `${base}${SEPARATOR}${relative}`;
};

const reference =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] => {
    const path = Str.trim(text);
    if (!isLiteralPath(path) || !isLiteralPath(base)) {
      return [];
    }
    return [{ kind, field, path: joinPath(base, path), text, line, column }];
  };

const isPositive = ({ text }: Located): boolean => !Str.startsWith(NEGATION)(Str.trim(text));

const globsIn = (field: string, node: Option.Option<YamlNode>): readonly WorkflowReference[] =>
  pipe(
    itemsOf(node),
    Arr.flatMap((item) => pipe(item, Option.some, stringOf, Option.toArray)),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", field)),
  );

const filtersOf = ([event, filters]: Entry): readonly WorkflowReference[] =>
  pipe(
    FILTER_KEYS,
    Arr.flatMap((key) => globsIn(`on.${event}.${key}`, pipe(filters, Option.some, childOf(key)))),
  );

const workingDirectoryOf = (owner: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(owner, descend("defaults", "run", "working-directory"), stringOf);

const directoryOf = (found: Option.Option<Located>, base: string): string =>
  pipe(
    found,
    Option.map(({ text }) => joinPath(ROOT, text)),
    Option.getOrElse(() => base),
  );

const located =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  (found: Option.Option<Located>): readonly WorkflowReference[] =>
    pipe(found, Option.toArray, Arr.flatMap(reference(kind, field, base)));

const localUses = (node: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(
    node,
    childOf("uses"),
    stringOf,
    Option.filter(({ text }) => Str.startsWith(LOCAL)(text)),
  );

const scriptsIn =
  (field: string, base: string) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] =>
    pipe(
      Str.split(text, TOKEN_SEPARATOR),
      Arr.filter((token) => SCRIPT.test(token)),
      Arr.dedupe,
      Arr.flatMap((token) => pipe({ text: token, line, column }, reference("script", field, base))),
    );

const isFileInput = ([key]: Entry): boolean =>
  Str.endsWith(FILE_INPUT_SUFFIX)(key) || key === DEPENDENCY_PATH_INPUT;

const linesOf = ({ text, line, column }: Located): readonly Located[] =>
  pipe(
    Str.split(text, LINE),
    Arr.map((each) => ({ text: each, line, column })),
  );

const fileInputOf =
  (field: string) =>
  ([key, value]: Entry): readonly WorkflowReference[] =>
    pipe(
      value,
      Option.some,
      stringOf,
      Option.toArray,
      Arr.flatMap(linesOf),
      Arr.flatMap(reference("glob", `${field}.with.${key}`)),
    );

const fileInputsIn = (field: string, step: YamlNode): readonly WorkflowReference[] =>
  pipe(
    step,
    Option.some,
    childOf("with"),
    entriesOf,
    Arr.filter(isFileInput),
    Arr.flatMap(fileInputOf(field)),
  );

const scriptReferencesOf = (
  field: string,
  directory: string,
  step: YamlNode,
): readonly WorkflowReference[] =>
  pipe(
    step,
    Option.some,
    childOf("run"),
    stringOf,
    Option.toArray,
    Arr.flatMap(scriptsIn(`${field}.run`, directory)),
  );

const stepReferences =
  (job: string, base: string) =>
  (step: YamlNode, index: number): readonly WorkflowReference[] => {
    const field = `jobs.${job}.steps[${index}]`;
    const own = pipe(step, Option.some, childOf("working-directory"), stringOf);
    const directory = directoryOf(own, base);
    return [
      ...pipe(step, Option.some, localUses, located("action", `${field}.uses`)),
      ...pipe(own, located("directory", `${field}.working-directory`)),
      ...scriptReferencesOf(field, directory, step),
      ...fileInputsIn(field, step),
    ];
  };

const jobReferences =
  (base: string) =>
  ([job, node]: Entry): readonly WorkflowReference[] => {
    const own = pipe(node, Option.some, workingDirectoryOf);
    const steps = pipe(node, Option.some, childOf("steps"), itemsOf);
    const directory = directoryOf(own, base);
    return [
      ...pipe(node, Option.some, localUses, located("file", `jobs.${job}.uses`)),
      ...pipe(own, located("directory", `jobs.${job}.defaults.run.working-directory`)),
      ...pipe(steps, Arr.flatMap(stepReferences(job, directory))),
    ];
  };

const groupsOf =
  (pattern: RegExp, group: string) =>
  ({ text, line, column }: Located): readonly Located[] =>
    pipe(
      Arr.fromIterable(Str.matchAll(pattern)(text)),
      Arr.flatMap((match) =>
        pipe(
          Option.fromNullishOr(match.groups),
          Option.flatMap((groups) => Option.fromNullishOr(groups[group])),
          Option.toArray,
        ),
      ),
      Arr.map((value) => ({ text: value, line, column })),
    );

const hashFilesIn = (root: YamlNode): readonly WorkflowReference[] =>
  pipe(
    scalarsIn(root),
    Arr.flatMap(groupsOf(HASH_FILES, "arguments")),
    Arr.flatMap(groupsOf(QUOTED, "path")),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", "hashFiles")),
  );

const jobsOf = (root: YamlNode): readonly Entry[] =>
  pipe(root, Option.some, childOf("jobs"), entriesOf);

/** @internal */
export const workflowReferences = (root: YamlNode): readonly WorkflowReference[] => {
  const workflowDefault = pipe(root, Option.some, workingDirectoryOf);
  const base = directoryOf(workflowDefault, ROOT);
  return [
    ...pipe(root, Option.some, childOf("on"), entriesOf, Arr.flatMap(filtersOf)),
    ...pipe(workflowDefault, located("directory", "defaults.run.working-directory")),
    ...pipe(jobsOf(root), Arr.flatMap(jobReferences(base))),
    ...hashFilesIn(root),
  ];
};

const outputPathsOf = (step: YamlNode): readonly string[] =>
  pipe(
    step,
    Option.some,
    descend("with", "path"),
    stringOf,
    Option.toArray,
    Arr.flatMap(linesOf),
    Arr.map(({ text }) => joinPath(ROOT, text)),
    Arr.filter(isLiteralPath),
  );

/** @internal */
export const producedPaths = (root: YamlNode): readonly string[] =>
  pipe(
    jobsOf(root),
    Arr.flatMap(([, job]) => pipe(job, Option.some, childOf("steps"), itemsOf)),
    Arr.flatMap(outputPathsOf),
  );
