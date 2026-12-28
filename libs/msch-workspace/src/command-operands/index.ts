import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { hasExtension } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.command-operands.before */
const BEFORE = 1;

/** @hime5 msch.command-operands.run-value-flags */
const RUN_VALUE_FLAGS: ReadonlySet<string> = new Set([
  "--filter",
  "-F",
  "--remote-cache",
  "--log",
  "--concurrency-limit",
]);

/** @hime5 msch.command-operands.node-module-flags */
const NODE_MODULE_FLAGS: ReadonlySet<string> = new Set([
  "--import",
  "--require",
  "-r",
  "--loader",
  "--experimental-loader",
]);

/** @hime5 msch.command-operands.reader */
interface Reader {
  readonly valueFlags: ReadonlySet<string>;
  readonly isOperand: (word: string) => boolean;
}

/** @hime5 msch.command-operands.split */
interface Split {
  readonly options: readonly string[];
  readonly operand: Option.Option<string>;
}

const isFlag = Str.startsWith("-");

const isScript = hasExtension(SCRIPT_EXTENSIONS);

const splitAt =
  ({ valueFlags, isOperand }: Reader) =>
  (args: readonly string[]): Split => {
    const isValue = (index: number): boolean =>
      pipe(
        Arr.get(args, index - BEFORE),
        Option.exists((before) => valueFlags.has(before)),
      );
    return pipe(
      args,
      Arr.findFirstIndex((word, index) => isOperand(word) && !isValue(index)),
      Option.match({
        onNone: (): Split => ({ options: args, operand: Option.none() }),
        onSome: (index): Split => ({
          options: Arr.take(args, index),
          operand: Arr.get(args, index),
        }),
      }),
    );
  };

/** @hime5 msch.command-operands.start */
const START = 0;

/** @hime5 msch.command-operands.value-flag-step */
const VALUE_FLAG_STEP = 2;

const flagStep = (arg: string, valueFlags: ReadonlySet<string>): number => {
  if (valueFlags.has(arg)) {
    return VALUE_FLAG_STEP;
  }
  return BEFORE;
};

const positionalAt = (
  args: readonly string[],
  valueFlags: ReadonlySet<string>,
  index: number,
): Option.Option<string> => {
  const current = Arr.get(args, index);
  if (Option.isNone(current)) {
    return Option.none();
  }
  if (current.value === "--") {
    return Arr.get(args, index + BEFORE);
  }
  if (!isFlag(current.value)) {
    return current;
  }
  return positionalAt(args, valueFlags, index + flagStep(current.value, valueFlags));
};

/** @internal */
export const firstPositionalArg = (
  args: readonly string[],
  valueFlags: ReadonlySet<string>,
): Option.Option<string> => positionalAt(args, valueFlags, START);

export const splitAtTask = splitAt({
  valueFlags: RUN_VALUE_FLAGS,
  isOperand: (word) => !isFlag(word),
});

export const splitAtScript = splitAt({
  valueFlags: NODE_MODULE_FLAGS,
  isOperand: (word) => !isFlag(word) && isScript(word),
});
