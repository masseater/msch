import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Command, Pipeline, Redirection, SyntaxNode } from "unbash";

import { parseNormalizedShellSafely, commandWordsOf } from "./shell-syntax.ts";

/** @hime5 msch.shell-heredocs.start */
const START = 0;

/** @hime5 msch.shell-heredocs.stdin-fd */
const STDIN_FD = 0;

/** @hime5 msch.shell-heredocs.tail */
const TAIL = 1;

/** @hime5 msch.shell-heredocs.head */
const HEAD = 1;

/** @hime5 msch.shell-heredocs.step */
const STEP = 1;

/** @hime5 msch.shell-heredocs.stdin-redirect-operators */
const STDIN_REDIRECT_OPERATORS = new Set(["<", "<>", "<&"]);

/** @hime5 msch.shell-heredocs.dup-redirect-operators */
const DUP_REDIRECT_OPERATORS = new Set(["<&", ">&"]);

/** @hime5 msch.shell-heredocs.body */
export interface HeredocBody {
  readonly pos: number;
  readonly text: string;
}

/** @hime5 msch.shell-heredocs.rules */
export interface HeredocLaunchRules {
  readonly shellScriptOf: (program: string, args: readonly string[]) => Option.Option<string>;
  readonly shellCommandArgIndex: (args: readonly string[]) => Option.Option<number>;
  readonly unwrapWrapperWords: (words: readonly string[]) => {
    readonly split: Option.Option<{ readonly text: string }>;
    readonly offset: number;
  };
}

const targetsStdin = (redirect: Redirection): boolean => {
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

const isStdinSelfDupWord = (value: string): boolean => {
  let body = value;
  if (Str.endsWith("-")(body)) {
    body = Str.slice(START, body.length - TAIL)(body);
  }
  if (body.length === START) {
    return false;
  }
  for (const char of body) {
    if (char !== String(STDIN_FD)) {
      return false;
    }
  }
  return true;
};

const isStdinSelfDuplicate = (redirect: Redirection): boolean =>
  redirect.type === "Redirect" &&
  DUP_REDIRECT_OPERATORS.has(redirect.operator) &&
  Option.exists(Option.fromNullishOr(redirect.target), (target) =>
    isStdinSelfDupWord(target.value),
  );

const redirectOverridesStdin = (redirect: Redirection): boolean =>
  targetsStdin(redirect) && !isStdinSelfDuplicate(redirect);

const redirectsOverrideStdin = (redirects: readonly Redirection[]): boolean =>
  pipe(redirects, Arr.some(redirectOverridesStdin));

const hereDocBodiesInRedirects = (redirects: readonly Redirection[]): readonly HeredocBody[] =>
  pipe(
    redirects,
    Arr.findLast(redirectOverridesStdin),
    Option.filter((redirect) => redirect.type === "HereDoc"),
    Option.flatMap((redirect) => Option.fromNullishOr(redirect.body)),
    Option.toArray,
  );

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
  if (node.type === "Select" || node.type === "ArithmeticFor") {
    return [node.body];
  }
  return branchExecutionChildren(node);
};

const listExecutionChildren = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (node.type === "Script" || node.type === "CompoundList" || node.type === "AndOr") {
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

/** @hime5 msch.shell-heredocs.scan-context */
interface HeredocScan {
  readonly rules: HeredocLaunchRules;
  readonly seen: ReadonlySet<string>;
}

/** @hime5 msch.shell-heredocs.command-mode */
interface CommandStdinMode {
  readonly onBareShell: boolean;
  readonly isFilter: (program: string) => boolean;
  readonly checkAst: (nextScan: HeredocScan, root: SyntaxNode) => boolean;
}

const nestedScriptSatisfies = (
  scan: HeredocScan,
  script: string,
  checkAst: (nextScan: HeredocScan, root: SyntaxNode) => boolean,
): boolean => {
  if (scan.seen.has(script)) {
    return false;
  }
  const parsed = parseNormalizedShellSafely(script);
  if (Option.isNone(parsed)) {
    return false;
  }
  const nextScan: HeredocScan = {
    rules: scan.rules,
    seen: new Set([...scan.seen, script]),
  };
  return checkAst(nextScan, parsed.value.script);
};

const programScriptSatisfies = (
  scan: HeredocScan,
  launch: { readonly program: string; readonly args: readonly string[] },
  mode: CommandStdinMode,
): boolean => {
  if (launch.program === "eval") {
    return Option.exists(scan.rules.shellScriptOf(launch.program, launch.args), (nested) =>
      nestedScriptSatisfies(scan, nested, mode.checkAst),
    );
  }
  if (Arr.contains(SHELL_INTERPRETERS, launch.program)) {
    const commandArg = scan.rules.shellCommandArgIndex(launch.args);
    if (Option.isNone(commandArg)) {
      return mode.onBareShell;
    }
    return Option.exists(Arr.get(launch.args, commandArg.value), (nested) =>
      nestedScriptSatisfies(scan, nested, mode.checkAst),
    );
  }
  return mode.isFilter(launch.program);
};

const commandSatisfies = (scan: HeredocScan, command: Command, mode: CommandStdinMode): boolean => {
  if (Option.isNone(Option.fromNullishOr(command.name))) {
    return false;
  }
  const words = commandWordsOf(command);
  const { split, offset } = scan.rules.unwrapWrapperWords(words);
  if (Option.isSome(split)) {
    return nestedScriptSatisfies(scan, split.value.text, mode.checkAst);
  }
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  return programScriptSatisfies(scan, { program, args: Arr.drop(after, HEAD) }, mode);
};

const commandReadsOwnStdinAsShell = (
  scan: HeredocScan,
  command: Command,
  checkAst: (nextScan: HeredocScan, root: SyntaxNode) => boolean,
): boolean =>
  commandSatisfies(scan, command, { onBareShell: true, isFilter: () => false, checkAst });

const stageForwardsStdin = (scan: HeredocScan, node: SyntaxNode): boolean => {
  if (node.type === "Command") {
    return (
      !redirectsOverrideStdin(node.redirects) &&
      commandSatisfies(scan, node, {
        onBareShell: false,
        isFilter: (program) => STDIN_FORWARDING_FILTERS.has(program),
        checkAst: stageForwardsStdin,
      })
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
      commandReadsOwnStdinAsShell(scan, node, nodeReadsPipeStdinAsShell)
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
  pipelineReadsPipeStdinAsShell(scan, Arr.drop(commands, index + STEP), (candidate) =>
    nodeReadsPipeStdinAsShell(scan, candidate),
  );

const tailForwardsAll = (
  scan: HeredocScan,
  commands: readonly SyntaxNode[],
  index: number,
): boolean =>
  pipe(
    Arr.drop(commands, index + STEP),
    Arr.every((candidate) => stageForwardsStdin(scan, candidate)),
  );

const commandOutputHeredocs = (scan: HeredocScan, command: Command): readonly HeredocBody[] => {
  if (
    isBareHeredocCommand(command) ||
    commandReadsOwnStdinAsShell(scan, command, nodeReadsPipeStdinAsShell)
  ) {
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
  rules: HeredocLaunchRules,
  pipeline: Pipeline,
): readonly HeredocBody[] => {
  const found: HeredocBody[] = [];
  const scan: HeredocScan = { rules, seen: new Set() };
  const { commands } = pipeline;
  for (const [index, stage] of commands.entries()) {
    if (stageHasDownstreamShell(scan, commands, index)) {
      found.push(...stageOutputHeredocs(scan, stage));
    }
  }
  return found;
};

export const createHeredocBodiesOfNode =
  (rules: HeredocLaunchRules) =>
  (node: SyntaxNode): readonly HeredocBody[] => {
    const scan: HeredocScan = { rules, seen: new Set() };
    if (
      node.type === "Command" &&
      (isBareHeredocCommand(node) ||
        commandReadsOwnStdinAsShell(scan, node, nodeReadsPipeStdinAsShell))
    ) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Redirected" && nodeReadsPipeStdinAsShell(scan, node.command)) {
      return hereDocBodiesInRedirects(node.redirects);
    }
    if (node.type === "Pipeline") {
      return pipelineHeredocBodies(rules, node);
    }
    return [];
  };
