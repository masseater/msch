import type { defineRule } from "@r_masseater/fu4";
import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { SHELL_INTERPRETERS, YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { includesAny, startsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { hashFileQuotedIn, hashFilesInExpression, stripExpressionSpans } from "./hash-files.ts";
import { childOf, descend, entriesOf, itemsOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

type YamlNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["yaml"]
>;

/** @hime5 msch.workflow-references.root */
const ROOT = ".";

/** @hime5 msch.workflow-references.local */
const LOCAL = "./";

/** @hime5 msch.workflow-references.self-repository */
const SELF_REPOSITORY = "$/";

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

/** @hime5 msch.workflow-references.script */
const RUNNABLE_EXTENSIONS = new Set([
  ...pipe(
    SCRIPT_EXTENSIONS,
    Arr.filter((ext) => Str.endsWith("ts")(ext)),
  ),
  ...pipe(
    Arr.head(SHELL_INTERPRETERS),
    Option.map((shell) => `.${shell}`),
    Option.toArray,
  ),
]);

/** @hime5 msch.workflow-references.script-chars */
const SCRIPT_CHARS = new Set(
  Str.split("")("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.@/-"),
);

/** @hime5 msch.workflow-references.start */
const START = 0;

const isScriptToken = (token: string): boolean => {
  const ext = extname(token);
  if (!RUNNABLE_EXTENSIONS.has(ext)) {
    return false;
  }
  const stem = Str.slice(START, token.length - ext.length)(token);
  return Str.isNonEmpty(stem) && Arr.every(Arr.fromIterable(stem), (ch) => SCRIPT_CHARS.has(ch));
};

const scriptTokensIn = (text: string): readonly string[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) => [...launch.words, ...launch.redirects]),
    Arr.flatMap((token) => [token, ...Str.split("=")(token)]),
    Arr.filter(isScriptToken),
    Arr.dedupe,
  );

/** @hime5 msch.workflow-references.action-definitions */
export const ACTION_DEFINITIONS: readonly string[] = pipe(
  YAML_EXTENSIONS,
  Arr.map((extension) => `action${extension}`),
);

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

const isLiteralPath = (path: string): boolean =>
  Str.isNonEmpty(path) &&
  !includesAny(UNRESOLVED_MARKERS)(path) &&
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

const fromRoot = (uses: Located): Located => {
  if (!Str.startsWith(SELF_REPOSITORY)(uses.text)) {
    return uses;
  }
  return { ...uses, text: `${LOCAL}${Str.slice(SELF_REPOSITORY.length)(uses.text)}` };
};

const isLocal = ({ text }: Located): boolean => Str.startsWith(LOCAL)(text);

const usesOf = (node: YamlNode): Option.Option<Located> =>
  pipe(node, Option.some, childOf("uses"), stringOf);

const scriptsIn =
  (field: string, base: string) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] =>
    pipe(
      scriptTokensIn(text),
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
  (prefix: string, base: string) =>
  (step: YamlNode, index: number): readonly WorkflowReference[] => {
    const field = `${prefix}.steps[${index}]`;
    const own = pipe(step, Option.some, childOf("working-directory"), stringOf);
    const directory = directoryOf(own, base);
    return [
      ...pipe(
        usesOf(step),
        Option.map(fromRoot),
        Option.filter(isLocal),
        located("action", `${field}.uses`),
      ),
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
      ...pipe(usesOf(node), Option.filter(isLocal), located("file", `jobs.${job}.uses`)),
      ...pipe(own, located("directory", `jobs.${job}.defaults.run.working-directory`)),
      ...pipe(steps, Arr.flatMap(stepReferences(`jobs.${job}`, directory))),
    ];
  };

const ifConditionOf = (node: YamlNode): readonly Located[] =>
  pipe(
    node,
    Option.some,
    childOf("if"),
    stringOf,
    Option.map((item): Located => ({ ...item, text: stripExpressionSpans(item.text) })),
    Option.filter(({ text }) => Str.isNonEmpty(Str.trim(text))),
    Option.toArray,
  );

const jobsOf = (root: YamlNode): readonly Entry[] =>
  pipe(root, Option.some, childOf("jobs"), entriesOf);

const compositeStepsOf = (root: YamlNode): readonly YamlNode[] =>
  pipe(root, Option.some, descend("runs", "steps"), itemsOf);

const bareIfConditionsIn = (root: YamlNode): readonly Located[] => [
  ...pipe(
    jobsOf(root),
    Arr.flatMap(([, job]) => [
      ...ifConditionOf(job),
      ...pipe(job, Option.some, childOf("steps"), itemsOf, Arr.flatMap(ifConditionOf)),
    ]),
  ),
  ...pipe(compositeStepsOf(root), Arr.flatMap(ifConditionOf)),
];

const hashFilesIn = (root: YamlNode): readonly WorkflowReference[] =>
  pipe(
    [
      ...pipe(scalarsIn(root), Arr.flatMap(hashFileQuotedIn)),
      ...pipe(
        bareIfConditionsIn(root),
        Arr.flatMap((item) => hashFilesInExpression(item.text, item)),
      ),
    ],
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", "hashFiles")),
  );

/** @internal */
export const workflowReferences = (root: YamlNode): readonly WorkflowReference[] => {
  const workflowDefault = pipe(root, Option.some, workingDirectoryOf);
  const base = directoryOf(workflowDefault, ROOT);
  return [
    ...pipe(root, Option.some, childOf("on"), entriesOf, Arr.flatMap(filtersOf)),
    ...pipe(workflowDefault, located("directory", "defaults.run.working-directory")),
    ...pipe(jobsOf(root), Arr.flatMap(jobReferences(base))),
    ...pipe(compositeStepsOf(root), Arr.flatMap(stepReferences("runs", base))),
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
    [
      ...pipe(
        jobsOf(root),
        Arr.flatMap(([, job]) => pipe(job, Option.some, childOf("steps"), itemsOf)),
      ),
      ...compositeStepsOf(root),
    ],
    Arr.flatMap(outputPathsOf),
  );
