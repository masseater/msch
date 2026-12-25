import { launchesIn } from "@r_masseater/dravonel";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { splitAtScript, splitAtTask } from "#/command-operands.ts";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandKind, CommandSource } from "./command-kinds.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.command-problems.package-managers */
const PACKAGE_MANAGERS: readonly string[] = ["pnpm", "pnpx", "npm", "npx", "yarn", "bun", "bunx"];

/** @hime5 msch.command-problems.vite-plus */
const VITE_PLUS = "vp";

/** @hime5 msch.command-problems.run */
const RUN = "run";

/** @hime5 msch.command-problems.git */
const GIT = "git";

/** @hime5 msch.command-problems.github */
const GITHUB = "gh";

/** @hime5 msch.command-problems.merge */
const MERGE = "merge";

/** @hime5 msch.command-problems.skip-hooks */
const SKIP_HOOKS = "--no-verify";

/** @hime5 msch.command-problems.bypass-ruleset */
const BYPASS_RULESET = "--admin";

const isFilterFlag = (word: string): boolean =>
  Str.startsWith("-F")(word) || word === "--filter" || Str.startsWith("--filter=")(word);

const filtersPackages = ([subcommand, ...args]: readonly string[]): boolean =>
  subcommand === RUN && pipe(splitAtTask(args).options, Arr.some(isFilterFlag));

/** @hime5 msch.command-problems.task-kinds */
const TASK_KINDS: readonly CommandKind[] = [COMMAND_KIND.script, COMMAND_KIND.task];

/** @hime5 msch.command-problems.doc-kind */
const DOC_KIND: CommandKind = COMMAND_KIND.doc;

/** @hime5 msch.command-problems.node */
const NODE = "node";

/** @hime5 msch.command-problems.cargo */
const CARGO = "cargo";

/** @hime5 msch.command-problems.cargo-test */
const CARGO_TEST = "test";

/** @hime5 msch.command-problems.effect-lint */
const EFFECT_LINT = "effect-tsgo";

/** @hime5 msch.command-problems.effect-patch */
const EFFECT_PATCH = "patch";

const isLowerAlphaChar = (ch: string): boolean => ch >= "a" && ch <= "z";

const isLowerAlpha = (text: string): boolean =>
  Str.isNonEmpty(text) && Arr.every(Arr.fromIterable(text), isLowerAlphaChar);

const isInlineCodeFlag = (word: string): boolean => {
  if (
    word === "--eval" ||
    Str.startsWith("--eval=")(word) ||
    word === "--print" ||
    Str.startsWith("--print=")(word)
  ) {
    return true;
  }
  if (!Str.startsWith("-")(word) || Str.startsWith("--")(word)) {
    return false;
  }
  const letters = Str.slice("-".length)(word);
  return isLowerAlpha(letters) && (Str.includes("e")(letters) || Str.includes("p")(letters));
};

/** @hime5 msch.command-problems.command-rule */
interface CommandRule {
  readonly rule: RuleName;
  readonly applies: (source: CommandSource, launch: Launch) => boolean;
  readonly message: (command: string) => string;
}

const shownOf = ({ program, args }: Launch): string =>
  pipe([program, ...args], Arr.join(" "), Str.split("\n"), Arr.headNonEmpty);

/** @hime5 msch.command-problems.rules */
const RULES: readonly CommandRule[] = [
  {
    rule: "package-manager-command",
    applies: (source, { program, args }) =>
      Arr.contains(PACKAGE_MANAGERS, program) &&
      (source.kind !== DOC_KIND || Arr.isReadonlyArrayNonEmpty(args)),
    message: (command) =>
      `\`${command}\` calls the package manager directly. Run it through vp (vp install, vp add, vp exec, vp dlx, vp run), so that hooks, CI and sessions all use the toolchain Vite+ pins.`,
  },
  {
    rule: "skipped-gate",
    applies: (_source, { program, args }) =>
      (program === GIT && Arr.contains(args, SKIP_HOOKS)) ||
      (program === GITHUB && Arr.contains(args, MERGE) && Arr.contains(args, BYPASS_RULESET)),
    message: (command) =>
      `\`${command}\` skips a gate: ${SKIP_HOOKS} skips the hooks that run verify, and ${BYPASS_RULESET} bypasses the ruleset. Remove the flag and fix what the gate reports.`,
  },
  {
    rule: "filter-task",
    applies: (source, { program, args }) =>
      Arr.contains(TASK_KINDS, source.kind) && program === VITE_PLUS && filtersPackages(args),
    message: (command) =>
      `\`${command}\` wraps one package's task in another task. Write <package>#<task> in dependsOn instead, so that Vite+ sees the dependency and caches it.`,
  },
  {
    rule: "cargo-test-command",
    applies: (source, { program, args }) =>
      source.kind !== DOC_KIND && program === CARGO && Option.contains(Arr.head(args), CARGO_TEST),
    message: (command) =>
      `\`${command}\` runs the test binaries one after another. Run \`cargo nextest run --no-tests=pass\` with the same package flags, which runs every test in parallel. msch installs cargo-nextest.`,
  },
  {
    rule: "effect-patch-command",
    applies: (source, { program, args }) =>
      source.kind !== DOC_KIND &&
      program === EFFECT_LINT &&
      Option.contains(Arr.head(args), EFFECT_PATCH),
    message: (command) =>
      `\`${command}\` does what \`msch --prepare\` already does: it patches Oxlint, tsrs and an installed TypeScript with the Effect rules msch turns on. Remove the command.`,
  },
  {
    rule: "inline-script",
    applies: (source, { program, args }) =>
      source.kind !== DOC_KIND &&
      program === NODE &&
      pipe(splitAtScript(args).options, Arr.some(isInlineCodeFlag)),
    message: (command) =>
      `\`${command}\` runs code written inside a command, which gets copied from package to package. Put the code in bin/<name>.ts of the package that owns it, or in a shared package, and run it with node bin/<name>.ts.`,
  },
];

const problemsOf = (source: CommandSource): readonly Problem[] =>
  pipe(
    launchesIn(source.text),
    Arr.flatMap((launch) =>
      pipe(
        RULES,
        Arr.filter(({ applies }) => applies(source, launch)),
        Arr.map(({ rule, message }): Problem => ({
          file: source.file,
          ...source.position,
          rule,
          message: message(shownOf(launch)),
        })),
      ),
    ),
  );

export const commandProblems = (sources: readonly CommandSource[]): readonly Problem[] =>
  pipe(sources, Arr.flatMap(problemsOf));
