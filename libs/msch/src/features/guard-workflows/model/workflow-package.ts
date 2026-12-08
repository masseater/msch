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

/** @hime5 msch.workflow-package.workflow-path Matches a workflow file path and captures its stem, so a workflow named after a workspace can be caught. */
const WORKFLOW = /(?:^|\/)\.github\/workflows\/(?<name>[^/]+)\.ya?ml$/u;

/** @hime5 msch.workflow-package.action-path Matches a local composite action path and captures its directory name, so an action named after a workspace can be caught. */
const ACTION = /(?:^|\/)\.github\/actions\/(?<name>[^/]+)\/action\.ya?ml$/u;

/** @hime5 msch.workflow-package.package-filter Finds a --filter or -F argument in a run step and captures the package it selects. */
const PACKAGE_FILTER =
  /(?:^|\s)(?:--filter|-F)(?:\s+|=)(?<quote>["']?)(?<value>[^\s"'$][^\s"']*)\k<quote>/gu;

/** @hime5 msch.workflow-package.separator Path separator that marks where a workspace directory ends inside a referenced path. */
const SEPARATOR = "/";

/** @hime5 msch.workflow-package.word-separators Hyphens and underscores, replaced by spaces so a kebab or snake name still matches a workspace's words. */
const WORD_SEPARATORS = /[-_]/gu;

/** @hime5 msch.workflow-package.space Replacement for hyphens and underscores when a name is retried as separate words. */
const SPACE = " ";

/** @hime5 msch.workflow-package.first-line Position at the start of the file, where findings about the file's own name are reported. */
const FIRST_LINE: Located = { text: "", line: 1, column: 1 };

const packageMessage = (what: string, directory: string): string =>
  `${what} names the workspace ${directory}. A workflow or job made for one package does not scale: give the package a vp task and let the generic pipeline (verify, deploy, release, daily, task) find it.`;

const matching = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ names }) =>
        Arr.isReadonlyArrayNonEmpty(names) && Option.isSome(Str.match(patternOf(names))(text)),
    ),
    Option.map(({ directory }) => directory),
  );

const named = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  Option.orElse(matching(workspaces, text), () =>
    matching(workspaces, Str.replaceAll(WORD_SEPARATORS, SPACE)(text)),
  );

const containing = (workspaces: readonly NamedWorkspace[], path: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ directory }) => path === directory || Str.startsWith(`${directory}${SEPARATOR}`)(path),
    ),
    Option.map(({ directory }) => directory),
  );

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

type Finding = Pick<Report, "line" | "column" | "message">;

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

/** @hime5 msch.workflow-package.rule Lint rule that rejects workflows, jobs and actions written for a single workspace, because per-package pipelines do not scale. */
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
