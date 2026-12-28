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

/** @hime5 msch.shell-heredocs.stage-containers */
const STAGE_CONTAINER_TYPES = new Set([
  "BraceGroup",
  "Subshell",
  "CompoundList",
  "Statement",
  "AndOr",
]);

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

/** @hime5 msch.shell-heredocs.scan-context */
interface HeredocScan {
  readonly helpers: HeredocLaunchHelpers;
  readonly seen: ReadonlySet<string>;
}

const containerForwardsStdin = (
  node: SyntaxNode,
  check: (child: SyntaxNode) => boolean,
): boolean => {
  if (!STAGE_CONTAINER_TYPES.has(node.type)) {
    return false;
  }
  let forwards = false;
  forEachChild(node, (child) => {
    if (!forwards && check(child)) {
      forwards = true;
    }
  });
  return forwards;
};

const stageForwardsStdin = (scan: HeredocScan, node: SyntaxNode): boolean => {
  if (node.type === "Command") {
    return commandForwardsStdin(scan.helpers, node, scan.seen);
  }
  if (node.type === "Redirected") {
    return stageForwardsStdin(scan, node.command);
  }
  if (node.type === "Pipeline") {
    return pipe(
      node.commands,
      Arr.every((child) => stageForwardsStdin(scan, child)),
    );
  }
  return containerForwardsStdin(node, (child) => stageForwardsStdin(scan, child));
};

const stageHasDownstreamShell = (
  scan: HeredocScan,
  commands: readonly SyntaxNode[],
  index: number,
): boolean => {
  for (const candidate of Arr.drop(commands, index + NEXT)) {
    if (nodeReadsStdinAsShell(scan.helpers, candidate, scan.seen)) {
      return true;
    }
    if (!stageForwardsStdin(scan, candidate)) {
      return false;
    }
  }
  return false;
};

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
): readonly HeredocBody[] => {
  if (!STAGE_CONTAINER_TYPES.has(node.type)) {
    return [];
  }
  const found: HeredocBody[] = [];
  forEachChild(node, (child) => {
    found.push(...collect(child));
  });
  return found;
};

const redirectedOutputHeredocs = (
  scan: HeredocScan,
  node: Extract<SyntaxNode, { readonly type: "Redirected" }>,
  collect: (child: SyntaxNode) => readonly HeredocBody[],
): readonly HeredocBody[] => {
  if (nodeReadsStdinAsShell(scan.helpers, node.command, scan.seen)) {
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
    const seen = new Set<string>();
    if (
      node.type === "Command" &&
      (isBareHeredocCommand(node) || commandReadsStdinAsShell(helpers, node, seen))
    ) {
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
