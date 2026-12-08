import { defineRule } from "@r_masseater/fu4";
import type { Report, YamlNode } from "@r_masseater/fu4";
import { pairsOf } from "@r_masseater/fu4/rules";
import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { namedWorkspaces, patternOf } from "#/shared/workspace/index.ts";
import type { NamedWorkspace } from "#/shared/workspace/index.ts";

import { inRepository } from "./repository-services.ts";
import { workflowReferences } from "./workflow-references.ts";
import { childOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

/**
 * Matches a workflow file path and captures its stem, so a workflow named after a workspace can be
 * caught.
 * @hime5 msch.workflow-package.workflow-path
 */
const WORKFLOW = /(?:^|\/)\.github\/workflows\/(?<name>[^/]+)\.ya?ml$/u;

/**
 * Matches a local composite action path and captures its directory name, so an action named after a
 * workspace can be caught.
 * @hime5 msch.workflow-package.action-path
 */
const ACTION = /(?:^|\/)\.github\/actions\/(?<name>[^/]+)\/action\.ya?ml$/u;

/**
 * Finds a --filter or -F argument in a run step and captures the package it selects.
 * @hime5 msch.workflow-package.package-filter
 */
const PACKAGE_FILTER =
  /(?:^|\s)(?:--filter|-F)(?:\s+|=)(?<quote>["']?)(?<value>[^\s"'$][^\s"']*)\k<quote>/gu;

/**
 * Path separator that marks where a workspace directory ends inside a referenced path.
 * @hime5 msch.workflow-package.separator
 */
const SEPARATOR = "/";

/**
 * Hyphens and underscores, replaced by spaces so a kebab or snake name still matches a workspace's
 * words.
 * @hime5 msch.workflow-package.word-separators
 */
const WORD_SEPARATORS = /[-_]/gu;

/**
 * Replacement for hyphens and underscores when a name is retried as separate words.
 * @hime5 msch.workflow-package.space
 */
const SPACE = " ";

/**
 * Position at the start of the file, where findings about the file's own name are reported.
 * @hime5 msch.workflow-package.first-line
 */
const FIRST_LINE: Located = { text: "", line: 1, column: 1 };

/**
 * Explains why a workflow made for one workspace is reported and points to a vp task picked up by
 * the generic pipeline instead.
 */
const packageMessage = (what: string, directory: string): string =>
  `${what} names the workspace ${directory}. A workflow or job made for one package does not scale: give the package a vp task and let the generic pipeline (verify, deploy, release, daily, task) find it.`;

/** Finds the workspace whose name words appear in a text and returns its directory. */
const matching = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ names }) =>
        Arr.isReadonlyArrayNonEmpty(names) && Option.isSome(Str.match(patternOf(names))(text)),
    ),
    Option.map(({ directory }) => directory),
  );

/** Finds the workspace a text names, retrying with hyphens and underscores read as spaces. */
const named = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  Option.orElse(matching(workspaces, text), () =>
    matching(workspaces, Str.replaceAll(WORD_SEPARATORS, SPACE)(text)),
  );

/** Finds the workspace whose directory holds a path referenced by a workflow. */
const containing = (workspaces: readonly NamedWorkspace[], path: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ directory }) => path === directory || Str.startsWith(`${directory}${SEPARATOR}`)(path),
    ),
    Option.map(({ directory }) => directory),
  );

/**
 * Collects the package selectors of every --filter argument in the workflow's scalars, with their
 * positions.
 */
const filtersIn = (scalars: readonly Located[]): readonly Located[] =>
  pipe(
    scalars,
    Arr.flatMap(({ text, line, column }) =>
      pipe(
        Arr.fromIterable(Str.matchAll(PACKAGE_FILTER)(text)),
        Arr.flatMap((match) =>
          pipe(
            Option.fromNullishOr(match.groups),
            Option.flatMap((groups) => Option.fromNullishOr(groups["value"])),
            Option.toArray,
          ),
        ),
        Arr.map((value) => ({ text: value, line, column })),
      ),
    ),
  );

/** Turns a workspace that a workflow item points to into a finding at that item's position. */
const findingFor = (
  what: string,
  found: Located,
  directory: Option.Option<string>,
): readonly Finding[] =>
  pipe(
    directory,
    Option.map((workspace): Finding => ({
      line: found.line,
      column: found.column,
      message: packageMessage(what, workspace),
    })),
    Option.toArray,
  );

/** Position and message of one report, without the rule and file the host fills in. */
type Finding = Pick<Report, "line" | "column" | "message">;

/**
 * Gathers the names a workflow is known by: its file stem, its name field and the keys of its jobs.
 */
const namesIn = (stem: string, root: Option.Option<YamlNode>): readonly Located[] => [
  { ...FIRST_LINE, text: stem },
  ...pipe(root, childOf("name"), stringOf, Option.toArray),
  ...pipe(
    root,
    childOf("jobs"),
    Option.map((jobs) =>
      pipe(
        pairsOf(jobs),
        Arr.map(({ key }): Located => ({ text: key.value, line: key.line, column: key.column })),
      ),
    ),
    Option.getOrElse((): readonly Located[] => []),
  ),
];

/**
 * Reports every name, referenced path and --filter in a workflow that is made for one workspace.
 */
const workflowFindings = (
  workspaces: readonly NamedWorkspace[],
  stem: string,
  root: YamlNode,
): readonly Finding[] => {
  const fromNames = pipe(
    namesIn(stem, Option.some(root)),
    Arr.flatMap((found) => findingFor(`"${found.text}"`, found, named(workspaces, found.text))),
  );
  const referenced = pipe(
    workflowReferences(root),
    Arr.filter(({ field }) => !Str.startsWith("on.")(field)),
    Arr.flatMap((found) => findingFor(found.field, found, containing(workspaces, found.path))),
  );
  const filtered = pipe(
    filtersIn(scalarsIn(root)),
    Arr.flatMap((found) =>
      findingFor(`--filter ${found.text}`, found, matching(workspaces, found.text)),
    ),
  );
  return [...fromNames, ...referenced, ...filtered];
};

/**
 * Lint rule that rejects workflows, jobs and actions written for a single workspace, because
 * per-package pipelines do not scale.
 * @hime5 msch.workflow-package.rule
 */
export const workflowPackage = defineRule({
  meta: {
    description: "Reports workflows, jobs, actions and paths that are made for one workspace",
    kinds: ["workflow", "action"],
  },
  check: ({ filename, project, source, report }) =>
    Effect.gen(function* checkPackages() {
      const workspaces = yield* namedWorkspaces(project.root);
      const asWorkflow = groupOf("name")(WORKFLOW.exec(filename));
      const asAction = groupOf("name")(ACTION.exec(filename));
      const found: readonly Finding[] = [
        ...pipe(
          asAction,
          Option.flatMap((name) => named(workspaces, name)),
          Option.map((directory): Finding => ({
            ...FIRST_LINE,
            message: packageMessage(
              `The action ${Option.getOrElse(asAction, () => "")}`,
              directory,
            ),
          })),
          Option.toArray,
        ),
        ...pipe(
          Option.all([asWorkflow, Option.fromNullishOr(source.yaml)]),
          Option.map(([stem, root]) => workflowFindings(workspaces, stem, root)),
          Option.getOrElse((): readonly Finding[] => []),
        ),
      ];
      for (const each of found) {
        report(each);
      }
    }).pipe(inRepository),
});
