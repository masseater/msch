import type { YamlNode } from "@r_masseater/fu4";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { childOf, descend, entriesOf, itemsOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

/** @hime5 msch.workflow-references.root Directory a workflow's paths are relative to when no working directory is set: the repository root. */
const ROOT = ".";

/** @hime5 msch.workflow-references.local Prefix marking a path inside the repository, as in a local action reference. */
const LOCAL = "./";

/** @hime5 msch.workflow-references.negation Prefix that turns a path filter or hashFiles pattern into an exclusion, which names no file to check. */
const NEGATION = "!";

/** @hime5 msch.workflow-references.separator Character joining a working directory to a path below it. */
const SEPARATOR = "/";

/** @hime5 msch.workflow-references.line Line break splitting an input that lists one path per line. */
const LINE = "\n";

/** @hime5 msch.workflow-references.unresolved-markers Fragments showing a path depends on an expression or variable, so it cannot be checked before the run. */
const UNRESOLVED_MARKERS = ["${{", "$", "{"];

/** @hime5 msch.workflow-references.absolute-markers Prefixes of paths outside the repository, such as absolute or home paths, which are not checked. */
const ABSOLUTE_MARKERS = ["/", "~"];

/** @hime5 msch.workflow-references.file-input-suffix Ending of action input names that take a file path, such as a config file input. */
const FILE_INPUT_SUFFIX = "-file";

/** @hime5 msch.workflow-references.dependency-path-input Action input naming the lockfiles a cache depends on, which holds paths without the usual file suffix. */
const DEPENDENCY_PATH_INPUT = "cache-dependency-path";

/** @hime5 msch.workflow-references.filter-keys Trigger filters whose globs choose which changed files start a workflow. */
const FILTER_KEYS = ["paths", "paths-ignore"];

/** @hime5 msch.workflow-references.hash-files Matches a hashFiles call in an expression, capturing its arguments. */
const HASH_FILES = /hashFiles\((?<arguments>[^)]*)\)/gu;

/** @hime5 msch.workflow-references.quoted Matches a single-quoted path among the arguments of a hashFiles call. */
const QUOTED = /'(?<path>[^']*)'/gu;

/** @hime5 msch.workflow-references.script Matches a token of a shell command that names a TypeScript or shell script file. */
const SCRIPT = /^[\w.@/-]+\.(?:ts|mts|cts|sh)$/u;

/** @hime5 msch.workflow-references.token-separator Whitespace, shell operators and quotes that split a run script into tokens that might be script paths. */
const TOKEN_SEPARATOR = /[\s;&|()<>"'`=]+/u;

/** @hime5 msch.workflow-references.action-definitions File names that define a composite action inside a directory a local uses refers to. */
export const ACTION_DEFINITIONS: readonly string[] = ["action.yml", "action.yaml"];

export type ReferenceKind = "glob" | "file" | "script" | "directory" | "action";

export interface WorkflowReference extends Located {
  readonly kind: ReferenceKind;
  readonly field: string;
  readonly path: string;
}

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
