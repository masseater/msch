import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandKind, CommandSource } from "./command-kinds.ts";
import { simpleCommands } from "./command-words.ts";
import type { CommandWords } from "./command-words.ts";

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
  word === "-F" || word === "--filter" || Str.startsWith("--filter=")(word);

/** @hime5 msch.command-problems.task-kinds */
const TASK_KINDS: readonly CommandKind[] = [COMMAND_KIND.script, COMMAND_KIND.task];

/** @hime5 msch.command-problems.second */
const SECOND = 1;

/** @hime5 msch.command-problems.doc-kind */
const DOC_KIND: CommandKind = COMMAND_KIND.doc;

/** @hime5 msch.command-problems.node */
const NODE = "node";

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
  readonly applies: (source: CommandSource, words: CommandWords) => boolean;
  readonly message: (command: string) => string;
}

const programOf = (words: CommandWords): string => Arr.headNonEmpty(words);

const subcommandOf = (words: CommandWords): Option.Option<string> => Arr.get(words, SECOND);

/** @hime5 msch.command-problems.rules */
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
      pipe(words, Arr.some(isFilterFlag)),
    message: (command) =>
      `\`${command}\` wraps one package's task in another task. Write <package>#<task> in dependsOn instead, so that Vite+ sees the dependency and caches it.`,
  },
  {
    rule: "inline-script",
    applies: (source, words) =>
      source.kind !== DOC_KIND &&
      programOf(words) === NODE &&
      pipe(Arr.drop(words, SECOND), Arr.some(isInlineCodeFlag)),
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
