import { noop, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import { charAtOrEmpty, indexFrom } from "@r_masseater/msch-workspace/text-position";
import { Array as Arr, Option, String as Str, pipe } from "effect";

type Visitor = ReturnType<Parameters<typeof workflowRule>[0]["visitor"]>;

/** @hime5 msch.workflow-script.comment */
const COMMENT = "#";

/** @hime5 msch.workflow-script.continuation */
const CONTINUATION = "\\";

/** @hime5 msch.workflow-script.one-command */
const ONE_COMMAND = 1;

/** @hime5 msch.workflow-script.message */
const MESSAGE =
  "runs more than one command. Keep a step to one command, `vp run <task>` or `vp exec <bin>`, and put the logic in a Vite+ task in TypeScript.";

const isCommand = (line: string): boolean => Str.isNonEmpty(line) && !Str.startsWith(COMMENT)(line);

/** @hime5 msch.workflow-script.start */
const START = 0;

/** @hime5 msch.workflow-script.escape-step */
const ESCAPE_STEP = 2;

/** @hime5 msch.workflow-script.expr-open */
const EXPR_OPEN = "${{";

/** @hime5 msch.workflow-script.expr-close */
const EXPR_CLOSE = "}}";

const escapeStep = (line: string, end: number): number => {
  if (charAtOrEmpty(line, end) === "\\" && end + ONE_COMMAND < line.length) {
    return ESCAPE_STEP;
  }
  return ONE_COMMAND;
};

const tryDoubleQuote = (line: string, index: number): Option.Option<number> => {
  if (charAtOrEmpty(line, index) !== '"') {
    return Option.none();
  }
  let end = index + ONE_COMMAND;
  while (end < line.length && charAtOrEmpty(line, end) !== '"') {
    end += escapeStep(line, end);
  }
  if (end < line.length) {
    return Option.some(end + ONE_COMMAND);
  }
  return Option.none();
};

const tryQuoteOrExpr = (line: string, index: number): Option.Option<number> => {
  if (Str.startsWith(EXPR_OPEN, index)(line)) {
    return pipe(
      indexFrom(line, EXPR_CLOSE, index + EXPR_OPEN.length),
      Option.map((close) => close + EXPR_CLOSE.length),
    );
  }
  if (charAtOrEmpty(line, index) === "'") {
    return pipe(
      indexFrom(line, "'", index + ONE_COMMAND),
      Option.map((end) => end + ONE_COMMAND),
    );
  }
  return tryDoubleQuote(line, index);
};

const isChainOperator = (line: string, index: number): boolean => {
  const ch = charAtOrEmpty(line, index);
  return (
    Str.startsWith("&&", index)(line) ||
    Str.startsWith("||", index)(line) ||
    ch === ";" ||
    ch === "|"
  );
};

const chainsCommands = (line: string): boolean => {
  let index = START;
  while (index < line.length) {
    const skipped = tryQuoteOrExpr(line, index);
    if (Option.isSome(skipped)) {
      index = skipped.value;
    } else if (isChainOperator(line, index)) {
      return true;
    } else {
      index += ONE_COMMAND;
    }
  }
  return false;
};

const isContinued = (line: string): boolean =>
  Str.endsWith(CONTINUATION)(line) && !Str.startsWith(COMMENT)(line);

const commandLinesOf = (text: string): readonly string[] => {
  const joined: string[] = [];
  let open = "";
  for (const line of Str.split("\n")(text)) {
    const whole = `${open}${Str.trim(line)}`;
    if (isContinued(whole)) {
      open = Str.slice(START, -CONTINUATION.length)(whole);
    } else {
      joined.push(whole);
      open = "";
    }
  }
  return pipe([...joined, open], Arr.filter(isCommand));
};

const runsMoreThanOneCommand = (text: string): boolean => {
  const lines = commandLinesOf(text);
  return lines.length > ONE_COMMAND || pipe(lines, Arr.some(chainsCommands));
};

/**
 * @hime5 msch.workflow-script.rule
 * @internal
 */
export const workflowScript = workflowRule({
  description: "Reports a run step with more than one command, because the logic belongs in a task",
  visitor: (fail): Visitor => ({
    ...noop(),
    step: (step): void => {
      const runs = pipe(
        runOf(step),
        Option.flatMap(({ run }) => Option.fromNullishOr(run)),
        Option.filter(({ value }) => runsMoreThanOneCommand(value)),
        Option.toArray,
      );
      for (const found of runs) {
        fail(found, MESSAGE);
      }
    },
  }),
});
