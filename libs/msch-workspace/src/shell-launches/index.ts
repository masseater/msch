import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { forEachChild } from "unbash";
import type { Command, Redirection, SyntaxNode } from "unbash";

import {
  commandWordsOf,
  parseNormalizedShell,
  shellQuoteWord,
  stripTrailingShellComment,
} from "./shell-syntax.ts";

export { commandWordsOf, parseNormalizedShellSafely, shellQuoteWord } from "./shell-syntax.ts";

/** @hime5 msch.shell-launches.next */
const NEXT = 1;

/** @hime5 msch.shell-launches.after-value */
const AFTER_VALUE = 2;

/** @hime5 msch.shell-launches.start */
const START = 0;

/** @hime5 msch.shell-launches.write-redirects */
const WRITE_REDIRECTS: ReadonlySet<string> = new Set([">", ">>", ">|", "&>", "&>>"]);

/** @hime5 msch.shell-launches.shell-valued-options */
const SHELL_VALUED_OPTIONS: ReadonlySet<string> = new Set(["-o", "-O", "+o", "+O"]);

/** @hime5 msch.shell-launches.shell-long-valued-options */
const SHELL_LONG_VALUED_OPTIONS: ReadonlySet<string> = new Set(["--rcfile", "--init-file"]);

/** @hime5 msch.shell-launches.wrapper */
interface Wrapper {
  readonly valued: readonly string[];
  readonly operands: number;
}

const wrapper = (valued: readonly string[] = [], operands = START): Wrapper => ({
  valued,
  operands,
});

/** @hime5 msch.shell-launches.env-valued-options */
const ENV_VALUED_OPTIONS: readonly string[] = ["-u", "--unset", "-C", "--chdir"];

/** @hime5 msch.shell-launches.env-split-options */
const ENV_SPLIT_OPTIONS: readonly string[] = ["-S", "--split-string"];

/** @hime5 msch.shell-launches.wrappers */
const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map([
  ["command", wrapper()],
  ["env", wrapper(ENV_VALUED_OPTIONS)],
  ["exec", wrapper(["-a"])],
  ["nice", wrapper(["-n", "--adjustment"])],
  ["nohup", wrapper()],
  [
    "sudo",
    wrapper([
      "-u",
      "--user",
      "-g",
      "--group",
      "-p",
      "--prompt",
      "-C",
      "--close-from",
      "-D",
      "--chdir",
      "-R",
      "--chroot",
      "-r",
      "--role",
      "-t",
      "--type",
      "-h",
      "--host",
      "-T",
      "--command-timeout",
      "-U",
      "--other-user",
    ]),
  ],
  ["time", wrapper(["-f", "--format", "-o", "--output"])],
  ["timeout", wrapper(["-k", "--kill-after", "-s", "--signal"], NEXT)],
  [
    "xargs",
    wrapper([
      "-I",
      "-n",
      "--max-args",
      "-P",
      "--max-procs",
      "-d",
      "--delimiter",
      "-L",
      "-E",
      "-a",
      "--arg-file",
      "-s",
      "--max-chars",
      "-R",
      "--max-replacements",
      "-J",
      "-S",
    ]),
  ],
]);

/** @hime5 msch.shell-launches.launch */
type Launch = Readonly<{
  program: string;
  args: readonly string[];
  words: readonly string[];
  redirects: readonly string[];
}>;

const isOption = (word: string): boolean => Str.startsWith("-")(word) && word !== "-";

const isShellCommandFlag = (arg: string): boolean =>
  Str.startsWith("-")(arg) && !Str.startsWith("--")(arg) && Str.includes("c")(Str.slice(NEXT)(arg));

const isAlpha = (ch: string): boolean => (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");

const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";

const isNameStart = (ch: string): boolean => isAlpha(ch) || ch === "_";

const isNameChar = (ch: string): boolean => isNameStart(ch) || isDigit(ch);

const isAssignment = (word: string): boolean => {
  const eqAt = Str.indexOf("=")(word);
  if (Option.isNone(eqAt) || eqAt.value <= START) {
    return false;
  }
  const name = Str.slice(START, eqAt.value)(word);
  const first = name[START] ?? "";
  return isNameStart(first) && Arr.every(Arr.fromIterable(Str.slice(NEXT)(name)), isNameChar);
};

const isAttachedLongOption = (word: string): boolean =>
  Str.startsWith("--")(word) && Str.includes("=")(word);

const isShortFlagGroup = (word: string): boolean =>
  Str.startsWith("-")(word) && !Str.startsWith("--")(word) && word.length > NEXT;

/** @hime5 msch.shell-launches.split-spec */
interface EnvSplitSpec {
  readonly split: string;
  readonly restIndex: number;
}

/** @hime5 msch.shell-launches.short-flag-scan */
type ShortFlagScan =
  | { readonly kind: "none" }
  | { readonly kind: "consumes-next" }
  | { readonly kind: "split"; readonly spec: EnvSplitSpec };

const envSplitShortScan = (words: readonly string[], at: number, rest: string): ShortFlagScan => {
  if (Str.isNonEmpty(rest)) {
    return { kind: "split", spec: { split: rest, restIndex: at + NEXT } };
  }
  return Option.match(Arr.get(words, at + NEXT), {
    onNone: (): ShortFlagScan => ({ kind: "consumes-next" }),
    onSome: (split): ShortFlagScan => ({
      kind: "split",
      spec: { split, restIndex: at + AFTER_VALUE },
    }),
  });
};

const envValuedShortScan = (rest: string): ShortFlagScan => {
  if (Str.isNonEmpty(rest)) {
    return { kind: "none" };
  }
  return { kind: "consumes-next" };
};

const scanEnvShortFlags = (words: readonly string[], at: number, chars: string): ShortFlagScan => {
  const first = chars[START] ?? "";
  if (Str.isEmpty(first)) {
    return { kind: "none" };
  }
  const rest = Str.slice(NEXT)(chars);
  if (first === "u" || first === "C") {
    return envValuedShortScan(rest);
  }
  if (first === "S") {
    return envSplitShortScan(words, at, rest);
  }
  return scanEnvShortFlags(words, at, rest);
};

const isShortValuedFlag = (flag: string, ch: string): boolean =>
  flag.length === AFTER_VALUE && Str.startsWith("-")(flag) && flag[NEXT] === ch;

const shortGroupConsumesNext = (chars: string, valued: readonly string[]): boolean => {
  const first = chars[START] ?? "";
  if (Str.isEmpty(first)) {
    return false;
  }
  const rest = Str.slice(NEXT)(chars);
  if (
    pipe(
      valued,
      Arr.some((flag) => isShortValuedFlag(flag, first)),
    )
  ) {
    return Str.isEmpty(rest);
  }
  return shortGroupConsumesNext(rest, valued);
};

const optionConsumesNext = (
  words: readonly string[],
  at: number,
  valued: readonly string[],
): boolean => {
  const word = words[at] ?? "";
  if (Arr.contains(valued, word)) {
    return true;
  }
  if (isShortFlagGroup(word)) {
    return shortGroupConsumesNext(Str.slice(NEXT)(word), valued);
  }
  return false;
};

const afterOptions = (words: readonly string[], at: number, valued: readonly string[]): number => {
  const word = words[at] ?? "";
  if (word === "--") {
    return at + NEXT;
  }
  if (!isOption(word)) {
    return at;
  }
  if (isAttachedLongOption(word)) {
    return afterOptions(words, at + NEXT, valued);
  }
  if (optionConsumesNext(words, at, valued)) {
    return afterOptions(words, at + AFTER_VALUE, valued);
  }
  return afterOptions(words, at + NEXT, valued);
};

const splitSpecForWord = (
  words: readonly string[],
  at: number,
  word: string,
): Option.Option<EnvSplitSpec> => {
  if (Str.startsWith("--split-string=")(word)) {
    return Option.some({ split: Str.slice("--split-string=".length)(word), restIndex: at + NEXT });
  }
  if (Arr.contains(ENV_SPLIT_OPTIONS, word)) {
    return Option.map(Arr.get(words, at + NEXT), (split) => ({
      split,
      restIndex: at + AFTER_VALUE,
    }));
  }
  if (!isShortFlagGroup(word)) {
    return Option.none();
  }
  const scan = scanEnvShortFlags(words, at, Str.slice(NEXT)(word));
  if (scan.kind === "split") {
    return Option.some(scan.spec);
  }
  return Option.none();
};

const nextSplitOffset = (words: readonly string[], at: number): number => {
  if (optionConsumesNext(words, at, ENV_VALUED_OPTIONS)) {
    return AFTER_VALUE;
  }
  return NEXT;
};

const envSplitSpecAt = (words: readonly string[], at: number): Option.Option<EnvSplitSpec> => {
  const word = words[at] ?? "";
  if (word === "--" || !isOption(word)) {
    return Option.none();
  }
  return splitSpecForWord(words, at, word).pipe(
    Option.orElse(() => envSplitSpecAt(words, at + nextSplitOffset(words, at))),
  );
};

const joinedSplitText = (spec: EnvSplitSpec, started: readonly string[]): string => {
  const rest = Arr.drop(started, spec.restIndex);
  if (Arr.isReadonlyArrayEmpty(rest)) {
    return spec.split;
  }
  const head = stripTrailingShellComment(spec.split);
  const tail = pipe(rest, Arr.map(shellQuoteWord), Arr.join(" "));
  if (Str.isEmpty(Str.trim(head))) {
    return tail;
  }
  return `${head} ${tail}`;
};

/** @hime5 msch.shell-launches.resolved-split */
interface ResolvedSplit {
  readonly text: string;
  readonly argIndex: number;
}

const withEnvPrefixIfFlagged = (text: string): string => {
  if (Str.startsWith("-")(Str.trimStart(text))) {
    return `env ${text}`;
  }
  return text;
};

const envSplitFrom = (
  started: readonly string[],
  program: string,
  baseOffset: number,
): Option.Option<ResolvedSplit> => {
  if (program === "env") {
    return Option.map(envSplitSpecAt(started, NEXT), (spec) => ({
      text: withEnvPrefixIfFlagged(joinedSplitText(spec, started)),
      argIndex: baseOffset + spec.restIndex - NEXT,
    }));
  }
  return Option.none();
};

const envSplitEntriesIn = (
  words: readonly string[],
  baseOffset: number,
): readonly ResolvedSplit[] => {
  const skipped = pipe(words, Arr.takeWhile(isAssignment)).length;
  const started = Arr.drop(words, skipped);
  const startOffset = baseOffset + skipped;
  return pipe(
    Arr.head(started),
    Option.match({
      onNone: (): readonly ResolvedSplit[] => [],
      onSome: (head) => {
        const program = baseName(head);
        return Option.match(envSplitFrom(started, program, startOffset), {
          onSome: (split): readonly ResolvedSplit[] => [split],
          onNone: () =>
            Option.match(Option.fromNullishOr(WRAPPERS.get(program)), {
              onNone: (): readonly ResolvedSplit[] => [],
              onSome: ({ valued, operands }) => {
                const advance = afterOptions(started, NEXT, valued) + operands;
                return envSplitEntriesIn(Arr.drop(started, advance), startOffset + advance);
              },
            }),
        });
      },
    }),
  );
};

const wrapperFor = (started: readonly string[], first: string): Option.Option<Wrapper> => {
  const program = baseName(first);
  if (program === "env" && Option.isSome(envSplitSpecAt(started, NEXT))) {
    return Option.none();
  }
  return Option.fromNullishOr(WRAPPERS.get(program));
};

const withoutWrappers = (words: readonly string[]): readonly string[] => {
  const started = pipe(words, Arr.dropWhile(isAssignment));
  return pipe(
    Arr.head(started),
    Option.flatMap((first) => wrapperFor(started, first)),
    Option.match({
      onNone: () => started,
      onSome: ({ valued, operands }) =>
        withoutWrappers(Arr.drop(started, afterOptions(started, NEXT, valued) + operands)),
    }),
  );
};

export const unwrapWrapperWords = (
  words: readonly string[],
): { readonly split: Option.Option<ResolvedSplit>; readonly offset: number } => {
  const split = Arr.head(envSplitEntriesIn(words, START));
  const unwrapped = withoutWrappers(words);
  return { split, offset: words.length - unwrapped.length };
};

const isShellOption = (word: string): boolean => isOption(word) || Str.startsWith("+")(word);

const isShortShellFlagGroup = (word: string): boolean =>
  (Str.startsWith("-")(word) || Str.startsWith("+")(word)) &&
  !Str.startsWith("--")(word) &&
  word.length > NEXT;

const shortShellFlagConsumesNext = (chars: string): boolean => {
  const first = chars[START] ?? "";
  if (Str.isEmpty(first)) {
    return false;
  }
  const rest = Str.slice(NEXT)(chars);
  if (first === "o" || first === "O") {
    return Str.isEmpty(rest);
  }
  return shortShellFlagConsumesNext(rest);
};

const shellOptionConsumesNext = (word: string): boolean =>
  SHELL_VALUED_OPTIONS.has(word) ||
  SHELL_LONG_VALUED_OPTIONS.has(word) ||
  (isShortShellFlagGroup(word) && shortShellFlagConsumesNext(Str.slice(NEXT)(word)));

const shellCommandFlagAt = (args: readonly string[], at: number): Option.Option<number> => {
  const arg = args[at] ?? "";
  if (at >= args.length || arg === "--" || !isShellOption(arg)) {
    return Option.none();
  }
  if (isShellCommandFlag(arg)) {
    return Option.some(at);
  }
  if (shellOptionConsumesNext(arg)) {
    return shellCommandFlagAt(args, at + AFTER_VALUE);
  }
  return shellCommandFlagAt(args, at + NEXT);
};

const afterShellOpts = (words: readonly string[], at: number): number => {
  const word = words[at] ?? "";
  if (word === "--") {
    return at + NEXT;
  }
  if (!isShellOption(word)) {
    return at;
  }
  if (shellOptionConsumesNext(word)) {
    return afterShellOpts(words, at + AFTER_VALUE);
  }
  return afterShellOpts(words, at + NEXT);
};

export const shellCommandArgIndex = (args: readonly string[]): Option.Option<number> =>
  Option.map(shellCommandFlagAt(args, START), (flagAt) => {
    const flag = args[flagAt] ?? "";
    if (shellOptionConsumesNext(flag)) {
      return afterShellOpts(args, flagAt + AFTER_VALUE);
    }
    return afterShellOpts(args, flagAt + NEXT);
  });

const writtenBy = (redirects: readonly Redirection[]): readonly string[] =>
  pipe(
    redirects,
    Arr.flatMap((redirect) => {
      if (redirect.type === "Redirect" && WRITE_REDIRECTS.has(redirect.operator)) {
        return pipe(
          Option.fromNullishOr(redirect.target),
          Option.map(({ value }) => value),
          Option.toArray,
        );
      }
      return [];
    }),
  );

const dropLeadingDoubleDash = (args: readonly string[]): readonly string[] => {
  if (Option.contains(Arr.head(args), "--")) {
    return Arr.drop(args, NEXT);
  }
  return args;
};

const evalScriptOf = (args: readonly string[]): Option.Option<string> => {
  const parts = dropLeadingDoubleDash(args);
  return Option.liftPredicate(Arr.join(parts, " "), Str.isNonEmpty);
};

export const shellScriptOf = (program: string, args: readonly string[]): Option.Option<string> => {
  if (program === "eval") {
    return evalScriptOf(args);
  }
  if (!Arr.contains(SHELL_INTERPRETERS, program)) {
    return Option.none();
  }
  return Option.flatMap(shellCommandArgIndex(args), (at) => Arr.get(args, at));
};

const scriptOf = ({ program, args }: Launch): Option.Option<string> => shellScriptOf(program, args);

const launchOf = (command: Command): Launch => {
  const words = commandWordsOf(command);
  const [program = "", ...args] = withoutWrappers(words);
  return { program: baseName(program), args, words, redirects: writtenBy(command.redirects) };
};

const nestedLaunches = (
  scripts: readonly string[],
  seen: ReadonlySet<string>,
  recurse: (node: SyntaxNode, nextSeen: ReadonlySet<string>) => readonly Launch[],
): readonly Launch[] =>
  pipe(
    scripts,
    Arr.filter((text) => !seen.has(text)),
    Arr.flatMap((text) => recurse(parseNormalizedShell(text).script, new Set([...seen, text]))),
  );

const launchesFrom = (node: SyntaxNode, seen: ReadonlySet<string>): readonly Launch[] => {
  const found: Launch[] = [];
  if (node.type === "Command") {
    const launch = launchOf(node);
    const splitScripts = pipe(
      envSplitEntriesIn(launch.words, START),
      Arr.map(({ text }) => text),
    );
    const scripts = [...splitScripts, ...Option.toArray(scriptOf(launch))];
    found.push(launch, ...nestedLaunches(scripts, seen, launchesFrom));
  }
  forEachChild(node, (child) => {
    found.push(...launchesFrom(child, seen));
  });
  return found;
};

export const launchesIn = (text: string): readonly Launch[] =>
  launchesFrom(parseNormalizedShell(text).script, new Set());

const isInteractiveShellLaunch = ({ program, args }: Launch): boolean =>
  Arr.contains(SHELL_INTERPRETERS, program) && Option.isNone(shellCommandArgIndex(args));

export const commandAcceptsShellHeredoc = (command: Command): boolean => {
  if (Option.isNone(Option.fromNullishOr(command.name))) {
    return true;
  }
  const words = commandWordsOf(command);
  const { split, offset } = unwrapWrapperWords(words);
  if (Option.isSome(split)) {
    return pipe(launchesIn(split.value.text), Arr.some(isInteractiveShellLaunch));
  }
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  return (
    Arr.contains(SHELL_INTERPRETERS, program) &&
    Option.isNone(shellCommandArgIndex(Arr.drop(after, NEXT)))
  );
};

export const heredocBodiesOfCommand = (
  command: Command,
): readonly { readonly pos: number; readonly text: string }[] => {
  if (!commandAcceptsShellHeredoc(command)) {
    return [];
  }
  return pipe(
    command.redirects,
    Arr.flatMap((redirect) => {
      if (redirect.type !== "HereDoc") {
        return [];
      }
      return Option.toArray(Option.fromNullishOr(redirect.body));
    }),
  );
};

export const nestedShellScriptsOfWords = (words: readonly string[]): readonly string[] => {
  const { split, offset } = unwrapWrapperWords(words);
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  return [
    ...Option.toArray(
      pipe(
        split,
        Option.map(({ text }) => text),
      ),
    ),
    ...Option.toArray(shellScriptOf(program, Arr.drop(after, NEXT))),
  ];
};
