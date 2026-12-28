import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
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

/** @hime5 msch.shell-launches.wrappers */
const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map([
  ["command", wrapper()],
  ["env", wrapper(["-u", "--unset", "-C", "--chdir"])],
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

const isAssignment = (word: string): boolean =>
  pipe(
    parse(word).commands,
    Arr.head,
    Option.exists(
      ({ command }) => command.type === "Command" && Predicate.isUndefined(command.name),
    ),
  );

const afterOptions = (words: readonly string[], at: number, valued: readonly string[]): number => {
  const word = words[at] ?? "";
  if (word === "--") {
    return at + NEXT;
  }
  if (!isOption(word)) {
    return at;
  }
  if (Arr.contains(valued, word)) {
    return afterOptions(words, at + AFTER_VALUE, valued);
  }
  return afterOptions(words, at + NEXT, valued);
};

const withoutWrappers = (words: readonly string[]): readonly string[] => {
  const started = pipe(words, Arr.dropWhile(isAssignment));
  return pipe(
    Arr.head(started),
    Option.flatMap((first) => Option.fromNullishOr(WRAPPERS.get(baseName(first)))),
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
    Arr.findFirstIndex(args, (arg) => isOption(arg) && Str.endsWith("c")(arg)),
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
    const nested = pipe(scriptOf(launch), Option.map(parse), Option.toArray);
    found.push(launch, ...pipe(nested, Arr.flatMap(launchesFrom)));
  }
  forEachChild(node, (child) => {
    found.push(...launchesFrom(child));
  });
  return found;
};

export const launchesIn = (text: string): readonly Launch[] => launchesFrom(parse(text));
