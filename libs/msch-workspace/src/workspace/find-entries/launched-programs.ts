import { SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { RUN_TASKS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { firstPositionalArg } from "#/command-operands/index.ts";
import { launchesIn } from "#/shell-launches/index.ts";
import { nestedValues, stringsIn } from "#/workspace/config-literal.ts";

type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.launched-programs.exec-programs */
const EXEC_PROGRAMS: ReadonlySet<string> = new Set(["vp", "pnpm"]);

/** @hime5 msch.launched-programs.after-exec */
const AFTER_EXEC = 1;

/** @hime5 msch.launched-programs.no-value-flags */
const NO_VALUE_FLAGS: ReadonlySet<string> = new Set();

/** @hime5 msch.launched-programs.node */
const NODE = "node";

const programsOf = ({ program, args }: Launch): readonly string[] => {
  if (EXEC_PROGRAMS.has(program) && Option.contains(Arr.head(args), "exec")) {
    return Option.toArray(firstPositionalArg(Arr.drop(args, AFTER_EXEC), NO_VALUE_FLAGS));
  }
  return [program];
};

export const textsIn = (node: unknown): readonly string[] =>
  pipe(
    stringsIn(node),
    Arr.map(({ text }) => text),
  );

const commandsIn = (program: unknown): readonly string[] => [
  ...pipe(nestedValues(RUN_TASKS)(program), Arr.flatMap(textsIn)),
  ...pipe(textsIn(program), Arr.filter(Str.includes(" "))),
];

/** @internal */
export const launchesOf = (program: unknown): readonly Launch[] =>
  pipe(commandsIn(program), Arr.dedupe, Arr.flatMap(launchesIn));

/** @internal */
export const programsIn = (program: unknown): readonly string[] =>
  pipe(launchesOf(program), Arr.flatMap(programsOf), Arr.dedupe);

/** @internal */
export const nodeScriptsIn = (program: unknown): readonly string[] =>
  pipe(
    launchesOf(program),
    Arr.filter((launch) => Arr.contains(programsOf(launch), NODE)),
    Arr.flatMap(({ args }) => args),
    Arr.filter(Str.endsWith(SCRIPT_EXTENSION.ts)),
    Arr.dedupe,
  );
