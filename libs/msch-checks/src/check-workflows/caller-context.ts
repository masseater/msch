import { indexFrom } from "@r_masseater/msch-workspace/text-position";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.caller-context.contexts */
const CALLER_CONTEXTS = ["inputs.", "matrix.", "needs.", "steps.", "strategy."] as const;

/** @hime5 msch.caller-context.single */
const SINGLE = 1;

/** @hime5 msch.caller-context.start */
const START = 0;

/** @hime5 msch.caller-context.expr-open */
const EXPR_OPEN = "${{";

/** @hime5 msch.caller-context.expr-close */
const EXPR_CLOSE = "}}";

/** @hime5 msch.caller-context.expr-span */
interface ExprSpan {
  readonly expr: string;
  readonly next: number;
}

const isIdentChar = (char: string): boolean =>
  (char >= "a" && char <= "z") ||
  (char >= "A" && char <= "Z") ||
  (char >= "0" && char <= "9") ||
  char === "_";

const hasContextInExpr = (expr: string, ctx: string): boolean => {
  let cursor = START;
  while (cursor < expr.length) {
    const found = indexFrom(expr, ctx, cursor);
    if (Option.isNone(found)) {
      return false;
    }
    const at = found.value;
    if (at === START || !Option.exists(Str.charAt(at - SINGLE)(expr), isIdentChar)) {
      return true;
    }
    cursor = at + SINGLE;
  }
  return false;
};

const exprHasCallerContext = (expr: string): boolean =>
  pipe(
    CALLER_CONTEXTS,
    Arr.some((ctx) => hasContextInExpr(expr, ctx)),
  );

const nextExprSpan = (value: string, cursor: number): Option.Option<ExprSpan> =>
  pipe(
    indexFrom(value, EXPR_OPEN, cursor),
    Option.flatMap((open) =>
      pipe(
        indexFrom(value, EXPR_CLOSE, open + EXPR_OPEN.length),
        Option.map((close): ExprSpan => ({
          expr: Str.slice(open + EXPR_OPEN.length, close)(value),
          next: close + EXPR_CLOSE.length,
        })),
      ),
    ),
  );

/** @internal */
export const hasCallerContext = (value: string): boolean => {
  let cursor = START;
  while (cursor < value.length) {
    const span = nextExprSpan(value, cursor);
    if (Option.isNone(span)) {
      return false;
    }
    if (exprHasCallerContext(span.value.expr)) {
      return true;
    }
    cursor = span.value.next;
  }
  return false;
};
