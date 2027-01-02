import { Array as Arr, String as Str, pipe } from "effect";

import type { Raise } from "#/publish-workspace/raise.ts";

/** @hime5 msch.explain-raises.shown-reasons */
const SHOWN_REASONS = 10;

/** @hime5 msch.explain-raises.no-reasons */
const NO_REASONS = 0;

/** @internal */
export const describeRaises = (raises: readonly Raise[]): string =>
  pipe(
    raises,
    Arr.map(({ name, from, to }) => `- ${name}: ${from} → ${to}`),
    Arr.join("\n"),
  );

const withoutMentions = Str.replaceAll("@", "@&#8203;");

const reasonsOf = ({ reasons }: Raise): readonly string[] => {
  const rest = reasons.length - SHOWN_REASONS;
  const shown = pipe(
    reasons,
    Arr.take(SHOWN_REASONS),
    Arr.map((reason) => `  - ${withoutMentions(reason)}`),
  );
  if (rest <= NO_REASONS) {
    return shown;
  }
  return [...shown, `  - ほか ${String(rest)} 件`];
};

/** @internal */
export const explainRaises = (raises: readonly Raise[]): string =>
  pipe(
    raises,
    Arr.flatMap((raise) => [describeRaises([raise]), ...reasonsOf(raise)]),
    Arr.join("\n"),
  );
