import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, pipe } from "effect";
import type { Command, Pipeline, Redirection, SyntaxNode } from "unbash";

import { commandWordsOf } from "./shell-syntax.ts";

/** @hime5 msch.shell-heredocs.stdin-fd */
const STDIN_FD = 0;

/** @hime5 msch.shell-heredocs.next */
const NEXT = 1;

/** @hime5 msch.shell-heredocs.stdin-redirect-operators */
const STDIN_REDIRECT_OPERATORS = new Set(["<", "<>", "<&"]);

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

const redirectOverridesStdin = (redirect: Redirection): boolean => {
  const descriptor = Option.fromNullishOr(redirect.descriptor);
  if (Option.isSome(descriptor)) {
    return descriptor.value.type === "FileDescriptor" && descriptor.value.value === STDIN_FD;
  }
  return (
    redirect.type === "HereDoc" ||
    redirect.type === "HereString" ||
    STDIN_REDIRECT_OPERATORS.has(redirect.operator)
  );
};

const redirectsOverrideStdin = (redirects: readonly Redirection[]): boolean =>
  pipe(redirects, Arr.some(redirectOverridesStdin));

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

/** @hime5 msch.shell-heredocs.stdin-forwarding-filters */
const STDIN_FORWARDING_FILTERS = new Set([
  "cat",
  "tee",
  "sed",
  "awk",
  "gawk",
  "mawk",
  "nawk",
  "tr",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "head",
  "tail",
  "cut",
  "sort",
  "uniq",
  "envsubst",
  "base64",
]);

const branchExecutionChildren = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (node.type === "If") {
    return [
      node.clause,
      node.then,
      ...node.elif,
      ...Option.toArray(Option.fromNullishOr(node.else)),
    ];
  }
  if (node.type === "Elif") {
    return [node.clause, node.then];
  }
  if (node.type === "While") {
    return [node.clause, node.body];
  }
  if (node.type === "Case") {
    return node.items;
  }
  return [];
};

const controlBodyChildren = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (node.type === "Select" || node.type === "ArithmeticFor" || node.type === "Coproc") {
    return [node.body];
  }
  return branchExecutionChildren(node);
};

const listExecutionChildren = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (node.type === "CompoundList" || node.type === "AndOr") {
    return node.commands;
  }
  if (node.type === "Statement") {
    return [node.command];
  }
  return controlBodyChildren(node);
};

const executionChildrenOf = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (
    node.type === "BraceGroup" ||
    node.type === "Subshell" ||
    node.type === "For" ||
    node.type === "CaseItem"
  ) {
    return [node.body];
  }
  return listExecutionChildren(node);
};

const isBareHeredocCommand = (command: Command): boolean =>
  Option.isNone(Option.fromNullishOr(command.name)) &&
  !pipe(
    command.prefix,
    Arr.some((item) => item.type === "Assignment"),
  );

/** @hime5 msch.shell-heredocs.launch-matcher */
type LaunchMatcher = (
  helpers: HeredocLaunchHelpers,
  launch: { readonly program: string; readonly args: readonly string[] },
  scriptCheck: (script: string) => boolean,
) => boolean;

const isLaunchForwardingStdin: LaunchMatcher = (helpers, launch, scriptCheck) => {
  if (STDIN_FORWARDING_FILTERS.has(launch.program)) {
    return true;
  }
  return isLaunchReadingStdin(helpers, launch, scriptCheck);
};

const scriptMatchesLaunch = (
  matcher: LaunchMatcher,
  helpers: HeredocLaunchHelpers,
  input: { readonly script: string; readonly seen: ReadonlySet<string> },
): boolean => {
  if (input.seen.has(input.script)) {
    return false;
  }
  const nextSeen = new Set([...input.seen, input.script]);
  return pipe(
    helpers.launchesIn(input.script),
    Arr.some((launch) =>
      matcher(helpers, launch, (nested) =>
        scriptMatchesLaunch(matcher, helpers, { script: nested, seen: nextSeen }),
      ),
    ),
  );
};

const commandMatchesLaunch = (
  matcher: LaunchMatcher,
  helpers: HeredocLaunchHelpers,
  input: { readonly command: Command; readonly seen: ReadonlySet<string> },
): boolean => {
  if (Option.isNone(Option.fromNullishOr(input.command.name))) {
    return false;
  }
  const words = commandWordsOf(input.command);
  const { split, offset } = helpers.unwrapWrapperWords(words);
  if (Option.isSome(split)) {
    return scriptMatchesLaunch(matcher, helpers, { script: split.value.text, seen: input.seen });
  }
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  return matcher(helpers, { program, args: Arr.drop(after, NEXT) }, (script) =>
    scriptMatchesLaunch(matcher, helpers, { script, seen: input.seen }),
  );
};

const commandReadsStdinAsShell = (
  helpers: HeredocLaunchHelpers,
  command: Command,
  seen: ReadonlySet<string>,
): boolean => commandMatchesLaunch(isLaunchReadingStdin, helpers, { command, seen });

const commandForwardsStdin = (
  helpers: HeredocLaunchHelpers,
  command: Command,
  seen: ReadonlySet<string>,
): boolean => commandMatchesLaunch(isLaunchForwardingStdin, helpers, { command, seen });

/** @hime5 msch.shell-heredocs.scan-context */
interface HeredocScan {
  readonly helpers: HeredocLaunchHelpers;
  readonly seen: ReadonlySet<string>;
}

const stageForwardsStdin = (scan: HeredocScan, node: SyntaxNode): boolean => {
  if (node.type === "Command") {
    return (
      !redirectsOverrideStdin(node.redirects) && commandForwardsStdin(scan.helpers, node, scan.seen)
    );
  }
  if (node.type === "Redirected") {
    return !redirectsOverrideStdin(node.redirects) && stageForwardsStdin(scan, node.command);
  }
  if (node.type === "Pipeline") {
    return pipe(
      node.commands,
      Arr.every((child) => stageForwardsStdin(scan, child)),
    );
  }
  return pipe(
    executionChildrenOf(node),
    Arr.some((child) => stageForwardsStdin(scan, child)),
  );
};

const pipelineReadsPipeStdinAsShell = (
  scan: HeredocScan,
  commands: readonly SyntaxNode[],
  readsShell: (stage: SyntaxNode) => boolean,
): boolean => {
  for (const stage of commands) {
    if (readsShell(stage)) {
      return true;
    }
    if (!stageForwardsStdin(scan, stage)) {
      return false;
    }
  }
  return false;
};

const nodeReadsPipeStdinAsShell = (scan: HeredocScan, node: SyntaxNode): boolean => {
  const readsShell = (child: SyntaxNode): boolean => nodeReadsPipeStdinAsShell(scan, child);
  if (node.type === "Command") {
    return (
      !redirectsOverrideStdin(node.redirects) &&
      commandReadsStdinAsShell(scan.helpers, node, scan.seen)
    );
  }
  if (node.type === "Redirected") {
    return !redirectsOverrideStdin(node.redirects) && readsShell(node.command);
  }
  if (node.type === "Pipeline") {
    return pipelineReadsPipeStdinAsShell(scan, node.commands, readsShell);
  }
  return pipe(executionChildrenOf(node), Arr.some(readsShell));
};

const stageHasDownstreamShell = (
  scan: HeredocScan,
  commands: readonly SyntaxNode[],
  index: number,
): boolean =>
  pipelineReadsPipeStdinAsShell(scan, Arr.drop(commands, index + NEXT), (candidate) =>
    nodeReadsPipeStdinAsShell(scan, candidate),
  );

const tailForwardsAll = (
  scan: HeredocScan,
  commands: readonly SyntaxNode[],
  index: number,
): boolean =>
  pipe(
    Arr.drop(commands, index + NEXT),
    Arr.every((candidate) => stageForwardsStdin(scan, candidate)),
  );

const commandOutputHeredocs = (scan: HeredocScan, command: Command): readonly HeredocBody[] => {
  if (isBareHeredocCommand(command) || commandReadsStdinAsShell(scan.helpers, command, scan.seen)) {
    return [];
  }
  return hereDocBodiesInRedirects(command.redirects);
};

const nestedPipelineOutputHeredocs = (
  scan: HeredocScan,
  pipeline: Pipeline,
  collect: (stage: SyntaxNode) => readonly HeredocBody[],
): readonly HeredocBody[] => {
  const nested: HeredocBody[] = [];
  for (const [index, stage] of pipeline.commands.entries()) {
    if (
      !stageHasDownstreamShell(scan, pipeline.commands, index) &&
      tailForwardsAll(scan, pipeline.commands, index)
    ) {
      nested.push(...collect(stage));
    }
  }
  return nested;
};

const containerOutputHeredocs = (
  node: SyntaxNode,
  collect: (child: SyntaxNode) => readonly HeredocBody[],
): readonly HeredocBody[] => pipe(executionChildrenOf(node), Arr.flatMap(collect));

const redirectedOutputHeredocs = (
  scan: HeredocScan,
  node: Extract<SyntaxNode, { readonly type: "Redirected" }>,
  collect: (child: SyntaxNode) => readonly HeredocBody[],
): readonly HeredocBody[] => {
  if (nodeReadsPipeStdinAsShell(scan, node.command)) {
    return [];
  }
  return [...hereDocBodiesInRedirects(node.redirects), ...collect(node.command)];
};

const stageOutputHeredocs = (scan: HeredocScan, node: SyntaxNode): readonly HeredocBody[] => {
  const collect = (child: SyntaxNode): readonly HeredocBody[] => stageOutputHeredocs(scan, child);
  if (node.type === "Command") {
    return commandOutputHeredocs(scan, node);
  }
  if (node.type === "Redirected") {
    return redirectedOutputHeredocs(scan, node, collect);
  }
  if (node.type === "Pipeline") {
    return nestedPipelineOutputHeredocs(scan, node, collect);
  }
  return containerOutputHeredocs(node, collect);
};

const pipelineHeredocBodies = (
  helpers: HeredocLaunchHelpers,
  pipeline: Pipeline,
): readonly HeredocBody[] => {
  const found: HeredocBody[] = [];
  const scan: HeredocScan = { helpers, seen: new Set() };
  const { commands } = pipeline;
  for (const [index, stage] of commands.entries()) {
    if (stageHasDownstreamShell(scan, commands, index)) {
      found.push(...stageOutputHeredocs(scan, stage));
    }
  }
  return found;
};

export const createHeredocBodiesOfNode =
  (helpers: HeredocLaunchHelpers) =>
  (node: SyntaxNode): readonly HeredocBody[] => {
    const scan: HeredocScan = { helpers, seen: new Set() };
    if (
      node.type === "Command" &&
      (isBareHeredocCommand(node) || commandReadsStdinAsShell(helpers, node, scan.seen))
    ) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Redirected" && nodeReadsPipeStdinAsShell(scan, node.command)) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Pipeline") {
      return pipelineHeredocBodies(helpers, node);
    }
    return [];
  };
