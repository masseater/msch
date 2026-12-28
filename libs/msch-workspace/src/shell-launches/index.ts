import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { forEachChild, parse } from "unbash";
import type { Command, Redirection, SyntaxNode } from "unbash";

/** @hime5 msch.shell-launches.next */
const NEXT = 1;

/** @hime5 msch.shell-launches.after-value */
const AFTER_VALUE = 2;

/** @hime5 msch.shell-launches.start */
const START = 0;

/** @hime5 msch.shell-launches.write-redirects */
const WRITE_REDIRECTS: ReadonlySet<string> = new Set([">", ">>", ">|", "&>", "&>>"]);

/** @hime5 msch.shell-launches.shells */
const SHELLS: ReadonlySet<string> = new Set(["sh", "bash", "zsh", "dash"]);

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
  ["env", wrapper([...ENV_VALUED_OPTIONS, ...ENV_SPLIT_OPTIONS])],
  ["exec", wrapper(["-a"])],
  ["nice", wrapper(["-n", "--adjustment"])],
  ["nohup", wrapper()],
  ["sudo", wrapper(["-u", "--user", "-g", "--group"])],
  ["time", wrapper(["-f", "--format", "-o", "--output"])],
  ["timeout", wrapper(["-k", "--kill-after", "-s", "--signal"], NEXT)],
  ["xargs", wrapper(["-I", "-n", "--max-args", "-P", "--max-procs", "-d", "--delimiter", "-L"])],
]);

/** @hime5 msch.shell-launches.launch */
type Launch = Readonly<{
  program: string;
  args: readonly string[];
  words: readonly string[];
  redirects: readonly string[];
}>;

const isOption = (word: string): boolean => Str.startsWith("-")(word) && word !== "-";

export const isShellCommandFlag = (arg: string): boolean =>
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
  if (Arr.contains(valued, word)) {
    return afterOptions(words, at + AFTER_VALUE, valued);
  }
  return afterOptions(words, at + NEXT, valued);
};

const isShortFlagGroup = (word: string): boolean =>
  Str.startsWith("-")(word) && !Str.startsWith("--")(word) && word.length > NEXT;

const shortFlagRemainder = (word: string, flag: string): Option.Option<string> => {
  if (!isShortFlagGroup(word)) {
    return Option.none();
  }
  return Option.map(Str.indexOf(flag)(Str.slice(NEXT)(word)), (at) =>
    Str.slice(NEXT + at + NEXT)(word),
  );
};

/** @hime5 msch.shell-launches.split-spec */
interface EnvSplitSpec {
  readonly split: string;
  readonly restIndex: number;
}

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
  return Option.flatMap(shortFlagRemainder(word, "S"), (remainder) => {
    if (Str.isNonEmpty(remainder)) {
      return Option.some({ split: remainder, restIndex: at + NEXT });
    }
    return Option.map(Arr.get(words, at + NEXT), (split) => ({
      split,
      restIndex: at + AFTER_VALUE,
    }));
  });
};

const shortValuedConsumesNext = (word: string): boolean =>
  Option.exists(shortFlagRemainder(word, "u"), Str.isEmpty) ||
  Option.exists(shortFlagRemainder(word, "C"), Str.isEmpty);

const nextSplitOffset = (word: string): number => {
  if (Arr.contains(ENV_VALUED_OPTIONS, word) || shortValuedConsumesNext(word)) {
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
    Option.orElse(() => envSplitSpecAt(words, at + nextSplitOffset(word))),
  );
};

export const shellQuoteWord = (word: string): string =>
  `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`;

const joinedSplitText = (spec: EnvSplitSpec, started: readonly string[]): string => {
  const rest = Arr.drop(started, spec.restIndex);
  if (Arr.isReadonlyArrayEmpty(rest)) {
    return spec.split;
  }
  return `${spec.split} ${pipe(rest, Arr.map(shellQuoteWord), Arr.join(" "))}`;
};

const envSplitFrom = (started: readonly string[], program: string): Option.Option<string> => {
  if (program === "env") {
    return Option.map(envSplitSpecAt(started, NEXT), (spec) => joinedSplitText(spec, started));
  }
  return Option.none();
};

const envSplitStringsIn = (words: readonly string[]): readonly string[] => {
  const started = pipe(words, Arr.dropWhile(isAssignment));
  return pipe(
    Arr.head(started),
    Option.match({
      onNone: (): readonly string[] => [],
      onSome: (head) => {
        const program = baseName(head);
        return Option.match(envSplitFrom(started, program), {
          onSome: (split): readonly string[] => [split],
          onNone: () =>
            Option.match(Option.fromNullishOr(WRAPPERS.get(program)), {
              onNone: (): readonly string[] => [],
              onSome: ({ valued, operands }) =>
                envSplitStringsIn(
                  Arr.drop(started, afterOptions(started, NEXT, valued) + operands),
                ),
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
): { readonly split: Option.Option<string>; readonly offset: number } => {
  const split = Arr.head(envSplitStringsIn(words));
  const unwrapped = withoutWrappers(words);
  return { split, offset: words.length - unwrapped.length };
};

export const afterShellOptions = (words: readonly string[], at: number): number =>
  afterOptions(words, at, []);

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

const wordOf = (part: Command["args"][number]): string => {
  if (part.type === "Word") {
    return part.value;
  }
  return part.text;
};

const wordsOf = ({ prefix, name, args }: Command): readonly string[] => [
  ...pipe(
    prefix,
    Arr.filter((part) => part.type === "Assignment"),
    Arr.map(({ text }) => text),
  ),
  ...pipe(
    Option.toArray(Option.fromNullishOr(name)),
    Arr.map(({ value }) => value),
  ),
  ...pipe(args, Arr.map(wordOf)),
];

const evalScriptOf = (args: readonly string[]): Option.Option<string> => {
  const parts = pipe(
    args,
    Arr.dropWhile((arg) => arg === "--"),
  );
  return Option.liftPredicate(Arr.join(parts, " "), Str.isNonEmpty);
};

const leadingOptionsOf = (args: readonly string[]): readonly string[] =>
  pipe(
    args,
    Arr.takeWhile((arg) => arg !== "--" && isOption(arg)),
  );

const scriptOf = ({ program, args }: Launch): Option.Option<string> => {
  if (program === "eval") {
    return evalScriptOf(args);
  }
  if (!SHELLS.has(program)) {
    return Option.none();
  }
  return pipe(
    Arr.findFirstIndex(leadingOptionsOf(args), isShellCommandFlag),
    Option.flatMap((at) => Arr.get(args, afterOptions(args, at + NEXT, []))),
  );
};

const launchOf = (command: Command): Launch => {
  const words = wordsOf(command);
  const [program = "", ...args] = withoutWrappers(words);
  return { program: baseName(program), args, words, redirects: writtenBy(command.redirects) };
};

const launchesFrom = (node: SyntaxNode): readonly Launch[] => {
  const found: Launch[] = [];
  if (node.type === "Command") {
    const launch = launchOf(node);
    const splitNested = pipe(envSplitStringsIn(launch.words), Arr.map(parse));
    const scriptNested = pipe(scriptOf(launch), Option.map(parse), Option.toArray);
    found.push(launch, ...pipe([...splitNested, ...scriptNested], Arr.flatMap(launchesFrom)));
  }
  forEachChild(node, (child) => {
    found.push(...launchesFrom(child));
  });
  return found;
};

export const launchesIn = (text: string): readonly Launch[] => launchesFrom(parse(text));
