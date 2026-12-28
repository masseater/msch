import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, pipe } from "effect";
import { forEachChild } from "unbash";
import type { Command, Pipeline, Redirection, SyntaxNode } from "unbash";

import { commandWordsOf } from "./shell-syntax.ts";

/** @hime5 msch.shell-heredocs.next */
const NEXT = 1;

/** @hime5 msch.shell-heredocs.body */
export interface HeredocBody {
  readonly pos: number;
  readonly text: string;
}

/** @hime5 msch.shell-heredocs.helpers */
export interface HeredocLaunchHelpers {
  readonly launchesIn: (
    text: string,
  ) => readonly { readonly program: string; readonly args: readonly string[] }[];
  readonly shellCommandArgIndex: (args: readonly string[]) => Option.Option<number>;
  readonly unwrapWrapperWords: (words: readonly string[]) => {
    readonly split: Option.Option<{ readonly text: string }>;
    readonly offset: number;
  };
}

const hereDocBodiesInRedirects = (redirects: readonly Redirection[]): readonly HeredocBody[] =>
  pipe(
    redirects,
    Arr.flatMap((redirect) => {
      if (redirect.type !== "HereDoc") {
        return [];
      }
      return Option.toArray(Option.fromNullishOr(redirect.body));
    }),
  );

const directRedirectsOf = (node: SyntaxNode): readonly Redirection[] => {
  if (node.type === "Command" || node.type === "Redirected") {
    return node.redirects;
  }
  return [];
};

const isLaunchReadingStdin = (
  helpers: HeredocLaunchHelpers,
  launch: { readonly program: string; readonly args: readonly string[] },
  scriptCheck: (script: string) => boolean,
): boolean => {
  if (!Arr.contains(SHELL_INTERPRETERS, launch.program)) {
    return false;
  }
  const commandArg = helpers.shellCommandArgIndex(launch.args);
  if (Option.isNone(commandArg)) {
    return true;
  }
  return Option.exists(Arr.get(launch.args, commandArg.value), scriptCheck);
};

const scriptReadsStdinAsShell = (
  helpers: HeredocLaunchHelpers,
  script: string,
  seen: ReadonlySet<string>,
): boolean => {
  if (seen.has(script)) {
    return false;
  }
  const nextSeen = new Set([...seen, script]);
  return pipe(
    helpers.launchesIn(script),
    Arr.some((launch) =>
      isLaunchReadingStdin(helpers, launch, (nested) =>
        scriptReadsStdinAsShell(helpers, nested, nextSeen),
      ),
    ),
  );
};

const launchReadsStdinAsShell = (
  helpers: HeredocLaunchHelpers,
  launch: { readonly program: string; readonly args: readonly string[] },
  seen: ReadonlySet<string>,
): boolean =>
  isLaunchReadingStdin(helpers, launch, (script) => scriptReadsStdinAsShell(helpers, script, seen));

const commandReadsStdinAsShell = (
  helpers: HeredocLaunchHelpers,
  command: Command,
  seen: ReadonlySet<string>,
): boolean => {
  if (Option.isNone(Option.fromNullishOr(command.name))) {
    return true;
  }
  const words = commandWordsOf(command);
  const { split, offset } = helpers.unwrapWrapperWords(words);
  if (Option.isSome(split)) {
    return scriptReadsStdinAsShell(helpers, split.value.text, seen);
  }
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  return launchReadsStdinAsShell(helpers, { program, args: Arr.drop(after, NEXT) }, seen);
};

const nodeReadsStdinAsShell = (
  helpers: HeredocLaunchHelpers,
  node: SyntaxNode,
  seen: ReadonlySet<string>,
): boolean => {
  if (node.type === "Command") {
    return commandReadsStdinAsShell(helpers, node, seen);
  }
  if (node.type === "Redirected") {
    return nodeReadsStdinAsShell(helpers, node.command, seen);
  }
  let accepts = false;
  const visit = (child: SyntaxNode): void => {
    if (accepts) {
      return;
    }
    if (child.type === "Command" && commandReadsStdinAsShell(helpers, child, seen)) {
      accepts = true;
      return;
    }
    forEachChild(child, visit);
  };
  forEachChild(node, visit);
  return accepts;
};

const pipelineHeredocBodies = (
  helpers: HeredocLaunchHelpers,
  pipeline: Pipeline,
): readonly HeredocBody[] => {
  const found: HeredocBody[] = [];
  const seen = new Set<string>();
  const { commands } = pipeline;
  for (const [index, stage] of commands.entries()) {
    const next = Arr.get(commands, index + NEXT);
    const pipesToShell = Option.exists(next, (consumer) =>
      nodeReadsStdinAsShell(helpers, consumer, seen),
    );
    if (pipesToShell && !nodeReadsStdinAsShell(helpers, stage, seen)) {
      found.push(...hereDocBodiesInRedirects(directRedirectsOf(stage)));
    }
  }
  return found;
};

export const createHeredocBodiesOfNode =
  (helpers: HeredocLaunchHelpers) =>
  (node: SyntaxNode): readonly HeredocBody[] => {
    const seen = new Set<string>();
    if (node.type === "Command" && commandReadsStdinAsShell(helpers, node, seen)) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Redirected" && nodeReadsStdinAsShell(helpers, node.command, seen)) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Pipeline") {
      return pipelineHeredocBodies(helpers, node);
    }
    return [];
  };
