import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { CommandKind } from "./command-kinds.ts";
import type { CommandSource } from "./command-sources.ts";
import { simpleCommands } from "./command-words.ts";
import type { CommandWords } from "./command-words.ts";

/**
 * Programs that call a package manager directly instead of going through vp.
 * @hime5 msch.command-problems.package-managers
 */
const PACKAGE_MANAGERS: readonly string[] = ["pnpm", "pnpx", "npm", "npx", "yarn", "bun", "bunx"];

/**
 * Program name of the Vite+ command line, the one entry point for tasks.
 * @hime5 msch.command-problems.vite-plus
 */
const VITE_PLUS = "vp";

/**
 * Subcommand of vp that runs a task, checked when a task wraps another package's task.
 * @hime5 msch.command-problems.run
 */
const RUN = "run";

/**
 * Program whose hook-skipping flag counts as bypassing a gate.
 * @hime5 msch.command-problems.git
 */
const GIT = "git";

/**
 * GitHub CLI program, whose admin merge bypasses the branch ruleset.
 * @hime5 msch.command-problems.github
 */
const GITHUB = "gh";

/**
 * GitHub CLI subcommand that merges a pull request, flagged together with the admin flag.
 * @hime5 msch.command-problems.merge
 */
const MERGE = "merge";

/**
 * Git flag that skips the hooks running verify.
 * @hime5 msch.command-problems.skip-hooks
 */
const SKIP_HOOKS = "--no-verify";

/**
 * GitHub CLI flag that merges past the branch ruleset.
 * @hime5 msch.command-problems.bypass-ruleset
 */
const BYPASS_RULESET = "--admin";

/**
 * Matches the vp run flags that select another package, which should be a dependsOn entry instead.
 * @hime5 msch.command-problems.filter
 */
const FILTER = /^(?:--filter(?:=.*)?|-F)$/u;

/**
 * Command sources that define tasks, where wrapping a filtered run hides a dependency from Vite+.
 * @hime5 msch.command-problems.task-kinds
 */
const TASK_KINDS: readonly CommandKind[] = ["script", "task"];

/**
 * Position of the subcommand among the words of a command.
 * @hime5 msch.command-problems.second
 */
const SECOND = 1;

/**
 * Command source taken from documentation, where a bare package manager name or inline node code is
 * allowed.
 * @hime5 msch.command-problems.doc-kind
 */
const DOC_KIND: CommandKind = "doc";

/**
 * Program checked for code passed inline on the command line.
 * @hime5 msch.command-problems.node
 */
const NODE = "node";

/**
 * Matches node flags that evaluate or print code written inside the command.
 * @hime5 msch.command-problems.inline-code
 */
const INLINE_CODE = /^(?:--eval(?:=.*)?|--print(?:=.*)?|-[a-z]*[ep][a-z]*)$/u;

/**
 * One check over the words of a simple command, with the rule it reports and the message for the
 * offending command.
 */
interface CommandRule {
  readonly rule: RuleName;
  readonly applies: (source: CommandSource, words: CommandWords) => boolean;
  readonly message: (command: string) => string;
}

/** First word of a command, the program it starts. */
const programOf = (words: CommandWords): string => Arr.headNonEmpty(words);

/** Second word of a command when there is one. */
const subcommandOf = (words: CommandWords): Option.Option<string> => Arr.get(words, SECOND);

/**
 * Checks applied to every simple command in scripts, tasks and docs: direct package manager calls,
 * skipped gates, filtered task wrappers and inline node code.
 * @hime5 msch.command-problems.rules
 */
const RULES: readonly CommandRule[] = [
  {
    rule: "package-manager-command",
    applies: (source, words) =>
      Arr.contains(PACKAGE_MANAGERS, programOf(words)) &&
      (source.kind !== DOC_KIND || words.length > SECOND),
    message: (command) =>
      `\`${command}\` calls the package manager directly. Run it through vp (vp install, vp add, vp exec, vp dlx, vp run), so that hooks, CI and sessions all use the toolchain Vite+ pins.`,
  },
  {
    rule: "skipped-gate",
    applies: (_source, words) =>
      (programOf(words) === GIT && Arr.contains(words, SKIP_HOOKS)) ||
      (programOf(words) === GITHUB &&
        Arr.contains(words, MERGE) &&
        Arr.contains(words, BYPASS_RULESET)),
    message: (command) =>
      `\`${command}\` skips a gate: ${SKIP_HOOKS} skips the hooks that run verify, and ${BYPASS_RULESET} bypasses the ruleset. Remove the flag and fix what the gate reports.`,
  },
  {
    rule: "filter-task",
    applies: (source, words) =>
      Arr.contains(TASK_KINDS, source.kind) &&
      programOf(words) === VITE_PLUS &&
      Option.contains(subcommandOf(words), RUN) &&
      pipe(
        words,
        Arr.some((word) => FILTER.test(word)),
      ),
    message: (command) =>
      `\`${command}\` wraps one package's task in another task. Write <package>#<task> in dependsOn instead, so that Vite+ sees the dependency and caches it.`,
  },
  {
    rule: "inline-script",
    applies: (source, words) =>
      source.kind !== DOC_KIND &&
      programOf(words) === NODE &&
      pipe(
        Arr.drop(words, SECOND),
        Arr.some((word) => INLINE_CODE.test(word)),
      ),
    message: (command) =>
      `\`${command}\` runs code written inside a command, which gets copied from package to package. Put the code in bin/<name>.ts of the package that owns it, or in a shared package, and run it with node bin/<name>.ts.`,
  },
];

/** Splits one source into simple commands and reports each rule that applies to each of them. */
const problemsOf = (source: CommandSource): readonly Problem[] =>
  pipe(
    simpleCommands(source.text),
    Arr.flatMap((words) =>
      pipe(
        RULES,
        Arr.filter(({ applies }) => applies(source, words)),
        Arr.map(({ rule, message }): Problem => ({
          file: source.file,
          ...source.position,
          rule,
          message: message(Str.trim(Arr.join(words, " "))),
        })),
      ),
    ),
  );

/**
 * Reports every command in the given sources that bypasses Vite+, skips a gate, wraps another
 * package's task or runs inline code.
 */
export const commandProblems = (sources: readonly CommandSource[]): readonly Problem[] =>
  pipe(sources, Arr.flatMap(problemsOf));
