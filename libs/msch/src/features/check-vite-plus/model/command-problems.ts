import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { CommandKind } from "./command-kinds.ts";
import type { CommandSource } from "./command-sources.ts";
import { simpleCommands } from "./command-words.ts";
import type { CommandWords } from "./command-words.ts";

/** @hime5 msch.command-problems.package-managers Programs that call a package manager directly instead of going through vp. */
const PACKAGE_MANAGERS: readonly string[] = ["pnpm", "pnpx", "npm", "npx", "yarn", "bun", "bunx"];

/** @hime5 msch.command-problems.vite-plus Program name of the Vite+ command line, the one entry point for tasks. */
const VITE_PLUS = "vp";

/** @hime5 msch.command-problems.run Subcommand of vp that runs a task, checked when a task wraps another package's task. */
const RUN = "run";

/** @hime5 msch.command-problems.git Program whose hook-skipping flag counts as bypassing a gate. */
const GIT = "git";

/** @hime5 msch.command-problems.github GitHub CLI program, whose admin merge bypasses the branch ruleset. */
const GITHUB = "gh";

/** @hime5 msch.command-problems.merge GitHub CLI subcommand that merges a pull request, flagged together with the admin flag. */
const MERGE = "merge";

/** @hime5 msch.command-problems.skip-hooks Git flag that skips the hooks running verify. */
const SKIP_HOOKS = "--no-verify";

/** @hime5 msch.command-problems.bypass-ruleset GitHub CLI flag that merges past the branch ruleset. */
const BYPASS_RULESET = "--admin";

/** @hime5 msch.command-problems.filter Matches the vp run flags that select another package, which should be a dependsOn entry instead. */
const FILTER = /^(?:--filter(?:=.*)?|-F)$/u;

/** @hime5 msch.command-problems.task-kinds Command sources that define tasks, where wrapping a filtered run hides a dependency from Vite+. */
const TASK_KINDS: readonly CommandKind[] = ["script", "task"];

/** @hime5 msch.command-problems.second Position of the subcommand among the words of a command. */
const SECOND = 1;

/** @hime5 msch.command-problems.doc-kind Command source taken from documentation, where a bare package manager name or inline node code is allowed. */
const DOC_KIND: CommandKind = "doc";

/** @hime5 msch.command-problems.node Program checked for code passed inline on the command line. */
const NODE = "node";

/** @hime5 msch.command-problems.inline-code Matches node flags that evaluate or print code written inside the command. */
const INLINE_CODE = /^(?:--eval(?:=.*)?|--print(?:=.*)?|-[a-z]*[ep][a-z]*)$/u;

interface CommandRule {
  readonly rule: RuleName;
  readonly applies: (source: CommandSource, words: CommandWords) => boolean;
  readonly message: (command: string) => string;
}

const programOf = (words: CommandWords): string => Arr.headNonEmpty(words);

const subcommandOf = (words: CommandWords): Option.Option<string> => Arr.get(words, SECOND);

/** @hime5 msch.command-problems.rules Checks applied to every simple command in scripts, tasks and docs: direct package manager calls, skipped gates, filtered task wrappers and inline node code. */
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

export const commandProblems = (sources: readonly CommandSource[]): readonly Problem[] =>
  pipe(sources, Arr.flatMap(problemsOf));
