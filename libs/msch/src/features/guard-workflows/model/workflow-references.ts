import type { YamlNode } from "@r_masseater/fu4";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { childOf, descend, entriesOf, itemsOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

/**
 * Directory a workflow's paths are relative to when no working directory is set: the repository
 * root.
 * @hime5 msch.workflow-references.root
 */
const ROOT = ".";

/**
 * Prefix marking a path inside the repository, as in a local action reference.
 * @hime5 msch.workflow-references.local
 */
const LOCAL = "./";

/**
 * Prefix that turns a path filter or hashFiles pattern into an exclusion, which names no file to
 * check.
 * @hime5 msch.workflow-references.negation
 */
const NEGATION = "!";

/**
 * Character joining a working directory to a path below it.
 * @hime5 msch.workflow-references.separator
 */
const SEPARATOR = "/";

/**
 * Line break splitting an input that lists one path per line.
 * @hime5 msch.workflow-references.line
 */
const LINE = "\n";

/**
 * Fragments showing a path depends on an expression or variable, so it cannot be checked before the
 * run.
 * @hime5 msch.workflow-references.unresolved-markers
 */
const UNRESOLVED_MARKERS = ["${{", "$", "{"];

/**
 * Prefixes of paths outside the repository, such as absolute or home paths, which are not checked.
 * @hime5 msch.workflow-references.absolute-markers
 */
const ABSOLUTE_MARKERS = ["/", "~"];

/**
 * Ending of action input names that take a file path, such as a config file input.
 * @hime5 msch.workflow-references.file-input-suffix
 */
const FILE_INPUT_SUFFIX = "-file";

/**
 * Action input naming the lockfiles a cache depends on, which holds paths without the usual file
 * suffix.
 * @hime5 msch.workflow-references.dependency-path-input
 */
const DEPENDENCY_PATH_INPUT = "cache-dependency-path";

/**
 * Trigger filters whose globs choose which changed files start a workflow.
 * @hime5 msch.workflow-references.filter-keys
 */
const FILTER_KEYS = ["paths", "paths-ignore"];

/**
 * Matches a hashFiles call in an expression, capturing its arguments.
 * @hime5 msch.workflow-references.hash-files
 */
const HASH_FILES = /hashFiles\((?<arguments>[^)]*)\)/gu;

/**
 * Matches a single-quoted path among the arguments of a hashFiles call.
 * @hime5 msch.workflow-references.quoted
 */
const QUOTED = /'(?<path>[^']*)'/gu;

/**
 * Matches a token of a shell command that names a TypeScript or shell script file.
 * @hime5 msch.workflow-references.script
 */
const SCRIPT = /^[\w.@/-]+\.(?:ts|mts|cts|sh)$/u;

/**
 * Whitespace, shell operators and quotes that split a run script into tokens that might be script
 * paths.
 * @hime5 msch.workflow-references.token-separator
 */
const TOKEN_SEPARATOR = /[\s;&|()<>"'`=]+/u;

/**
 * File names that define a composite action inside a directory a local uses refers to.
 * @hime5 msch.workflow-references.action-definitions
 */
export const ACTION_DEFINITIONS: readonly string[] = ["action.yml", "action.yaml"];

/** What a workflow path should point at, which decides how its existence is checked. */
export type ReferenceKind = "glob" | "file" | "script" | "directory" | "action";

/**
 * A path a workflow refers to, with the field it came from and its position, so a missing target
 * can be reported.
 */
export interface WorkflowReference extends Located {
  readonly kind: ReferenceKind;
  readonly field: string;
  readonly path: string;
}

/** A key of a YAML mapping paired with its value. */
type Entry = readonly [string, YamlNode];

/** Tells whether a path contains any of the given fragments. */
const containsAny =
  (markers: readonly string[]) =>
  (path: string): boolean =>
    pipe(
      markers,
      Arr.some((marker) => Str.includes(marker)(path)),
    );

/** Tells whether a path begins with any of the given prefixes. */
const startsWithAny =
  (markers: readonly string[]) =>
  (path: string): boolean =>
    pipe(
      markers,
      Arr.some((marker) => Str.startsWith(marker)(path)),
    );

/**
 * Tells whether a path is fixed text inside the repository, so its target can be checked before the
 * workflow runs.
 */
const isLiteralPath = (path: string): boolean =>
  Str.isNonEmpty(path) &&
  !containsAny(UNRESOLVED_MARKERS)(path) &&
  !startsWithAny(ABSOLUTE_MARKERS)(path);

/** Drops a leading current-directory prefix from a path. */
const withoutLocal = (path: string): string => {
  if (Str.startsWith(LOCAL)(path)) {
    return Str.slice(LOCAL.length)(path);
  }
  return path;
};

/** Resolves a path against a working directory, both relative to the repository root. */
const joinPath = (base: string, path: string): string => {
  const relative = withoutLocal(Str.trim(path));
  if (base === ROOT) {
    return relative;
  }
  return `${base}${SEPARATOR}${relative}`;
};

/**
 * Builds the reference for a path found in a workflow, or none when the path or its base is not
 * checkable.
 */
const reference =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] => {
    const path = Str.trim(text);
    if (!isLiteralPath(path) || !isLiteralPath(base)) {
      return [];
    }
    return [{ kind, field, path: joinPath(base, path), text, line, column }];
  };

/** Tells whether a pattern includes files rather than excluding them. */
const isPositive = ({ text }: Located): boolean => !Str.startsWith(NEGATION)(Str.trim(text));

/** Collects the including globs a trigger filter lists. */
const globsIn = (field: string, node: Option.Option<YamlNode>): readonly WorkflowReference[] =>
  pipe(
    itemsOf(node),
    Arr.flatMap((item) => pipe(item, Option.some, stringOf, Option.toArray)),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", field)),
  );

/** Collects the path globs of one trigger's path filters. */
const filtersOf = ([event, filters]: Entry): readonly WorkflowReference[] =>
  pipe(
    FILTER_KEYS,
    Arr.flatMap((key) => globsIn(`on.${event}.${key}`, pipe(filters, Option.some, childOf(key)))),
  );

/** Reads the default working directory a workflow or job sets for its run steps. */
const workingDirectoryOf = (owner: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(owner, descend("defaults", "run", "working-directory"), stringOf);

/** Picks the working directory a run uses: its own if set, else the one inherited. */
const directoryOf = (found: Option.Option<Located>, base: string): string =>
  pipe(
    found,
    Option.map(({ text }) => joinPath(ROOT, text)),
    Option.getOrElse(() => base),
  );

/** Turns a value found in a workflow, if any, into the reference it makes. */
const located =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  (found: Option.Option<Located>): readonly WorkflowReference[] =>
    pipe(found, Option.toArray, Arr.flatMap(reference(kind, field, base)));

/** Reads a uses value that refers to an action or workflow inside the repository. */
const localUses = (node: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(
    node,
    childOf("uses"),
    stringOf,
    Option.filter(({ text }) => Str.startsWith(LOCAL)(text)),
  );

/** Finds the script files a run command executes, resolved against its working directory. */
const scriptsIn =
  (field: string, base: string) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] =>
    pipe(
      Str.split(text, TOKEN_SEPARATOR),
      Arr.filter((token) => SCRIPT.test(token)),
      Arr.dedupe,
      Arr.flatMap((token) => pipe({ text: token, line, column }, reference("script", field, base))),
    );

/** Tells whether an action input takes file paths, by its name. */
const isFileInput = ([key]: Entry): boolean =>
  Str.endsWith(FILE_INPUT_SUFFIX)(key) || key === DEPENDENCY_PATH_INPUT;

/** Splits a multi-line value into one entry per line, keeping the value's position. */
const linesOf = ({ text, line, column }: Located): readonly Located[] =>
  pipe(
    Str.split(text, LINE),
    Arr.map((each) => ({ text: each, line, column })),
  );

/** Collects the globs one file-taking action input lists. */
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

/** Collects the paths given to file-taking inputs of a step's action. */
const fileInputsIn = (field: string, step: YamlNode): readonly WorkflowReference[] =>
  pipe(
    step,
    Option.some,
    childOf("with"),
    entriesOf,
    Arr.filter(isFileInput),
    Arr.flatMap(fileInputOf(field)),
  );

/** Collects the script files a step's run command executes. */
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

/**
 * Collects every path one step refers to: its local action, working directory, scripts and file
 * inputs.
 */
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

/**
 * Collects every path one job refers to: its reusable workflow, default working directory and its
 * steps' paths.
 */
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

/** Extracts one named capture group from every match of a pattern in a located text. */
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

/** Collects the including paths passed to hashFiles anywhere in a workflow. */
const hashFilesIn = (root: YamlNode): readonly WorkflowReference[] =>
  pipe(
    scalarsIn(root),
    Arr.flatMap(groupsOf(HASH_FILES, "arguments")),
    Arr.flatMap(groupsOf(QUOTED, "path")),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", "hashFiles")),
  );

/** Lists a workflow's jobs with their names. */
const jobsOf = (root: YamlNode): readonly Entry[] =>
  pipe(root, Option.some, childOf("jobs"), entriesOf);

/**
 * Collects every repository path a workflow refers to, so a rule can report the ones that do not
 * exist.
 * @internal
 */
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

/** Lists the literal paths a step writes through its path input, such as a cache or download. */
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

/**
 * Lists paths a workflow's own steps create, which exist at run time even though they are missing
 * from the repository.
 * @internal
 */
export const producedPaths = (root: YamlNode): readonly string[] =>
  pipe(
    jobsOf(root),
    Arr.flatMap(([, job]) => pipe(job, Option.some, childOf("steps"), itemsOf)),
    Arr.flatMap(outputPathsOf),
  );
