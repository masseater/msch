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

export const isEnvValuedOption = (value: string): boolean =>
  Arr.contains(ENV_VALUED_OPTIONS, value);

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

const attachedSplitString = (word: string): Option.Option<string> => {
  if (Str.startsWith("--split-string=")(word)) {
    return Option.some(Str.slice("--split-string=".length)(word));
  }
  if (Str.startsWith("-S")(word) && word.length > AFTER_VALUE) {
    return Option.some(Str.slice(AFTER_VALUE)(word));
  }
  return Option.none();
};

const nextSplitOffset = (word: string): number => {
  if (Arr.contains(ENV_VALUED_OPTIONS, word)) {
    return AFTER_VALUE;
  }
  return NEXT;
};

const splitStringAt = (words: readonly string[], at: number): Option.Option<string> => {
  const word = words[at] ?? "";
  if (word === "--" || !isOption(word)) {
    return Option.none();
  }
  if (Arr.contains(ENV_SPLIT_OPTIONS, word)) {
    return Arr.get(words, at + NEXT);
  }
  return attachedSplitString(word).pipe(
    Option.orElse(() => splitStringAt(words, at + nextSplitOffset(word))),
  );
};

const envSplitFrom = (started: readonly string[], program: string): Option.Option<string> => {
  if (program === "env") {
    return splitStringAt(started, NEXT);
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

const withoutWrappers = (words: readonly string[]): readonly string[] => {
  const started = pipe(words, Arr.dropWhile(isAssignment));
  return pipe(
    Arr.head(started),
    Option.flatMap((first) => {
      const program = baseName(first);
      if (program === "env" && Option.isSome(splitStringAt(started, NEXT))) {
        return Option.none();
      }
      return Option.fromNullishOr(WRAPPERS.get(program));
    }),
    Option.match({
      onNone: () => started,
      onSome: ({ valued, operands }) =>
        withoutWrappers(Arr.drop(started, afterOptions(started, NEXT, valued) + operands)),
    }),
  );
};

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

const scriptOf = ({ program, args }: Launch): Option.Option<string> =>
  pipe(
    Arr.findFirstIndex(args, isShellCommandFlag),
    Option.filter(() => SHELLS.has(program)),
    Option.flatMap((at) => Arr.get(args, afterOptions(args, at + NEXT, []))),
  );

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
