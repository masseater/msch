import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { isMap, isSeq } from "yaml";

import { SETUP_ACTION, VERIFY_ACTION, pinned } from "./shared-actions.ts";
import { endOf, fieldOf, lineStart, scalarText, startOf, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

const CACHE_USE = /^actions\/cache(?:\/(?:restore|save))?@/u;
const SETUP_VP_USE = "voidzero-dev/setup-vp@";
const CHECKOUT_USE = "actions/checkout@";
const LOCAL_USE = /^(?:\$|\.)\/\.github\/actions\/(?<name>[^/@\s]+)$/u;
const MANAGED_PATH = /\.cache\/pnpm|vpa\/tools|\.cache\/msch|store-path/u;
const MANAGED_RUN =
  /npm\.flatt\.tech|vp install --frozen-lockfile|pnpm store (?:path|prune)|\.cache\/pnpm\/v/u;
const VP_COMMAND = /(?:^|[\s;&|(])vpx?\s/u;
const SETUP_INPUTS: readonly (readonly [string, string])[] = [
  ["cache", '"true"'],
  ["save", '"false"'],
  ["session-path", '"true"'],
];
const INDENT = "  ";
const FIRST = 0;

/** @internal */
export interface Rewrite {
  readonly steps: unknown;
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
  readonly inputs: readonly string[];
}

const runOf = fieldOf("run");

const pathOf = (step: unknown): string =>
  pipe(
    Option.liftPredicate(step, isMap),
    Option.map((map) => scalarText(map.getIn(["with", "path"], true))),
    Option.getOrElse(() => ""),
  );

const isManaged = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(SETUP_VP_USE)) ||
  (CACHE_USE.test(usesOf(step)) && MANAGED_PATH.test(pathOf(step))) ||
  MANAGED_RUN.test(runOf(step));

const localAction = (step: unknown): Option.Option<string> =>
  pipe(
    LOCAL_USE.exec(usesOf(step)),
    Option.fromNullishOr,
    Option.flatMapNullishOr(({ groups }) => groups),
    Option.flatMap(Rec.get("name")),
  );

const isSetup =
  (localSetups: ReadonlySet<string>) =>
  (step: unknown): boolean =>
    pipe(usesOf(step), Str.startsWith(`${SETUP_ACTION}@`)) ||
    pipe(
      localAction(step),
      Option.exists((name) => localSetups.has(name)),
    );

const runsVp = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(`${VERIFY_ACTION}@`)) || VP_COMMAND.test(runOf(step));

const valueOf = (inputs: readonly string[], name: string, fallback: string): string => {
  if (pipe(inputs, Arr.contains(name))) {
    return `\${{ inputs.${name} }}`;
  }
  return fallback;
};

const inputLines = (inputs: readonly string[], pad: string): readonly string[] => [
  `${pad}with:`,
  ...pipe(
    SETUP_INPUTS,
    Arr.map(([name, fallback]) => `${pad}${INDENT}${name}: ${valueOf(inputs, name, fallback)}`),
  ),
];

const prefixOf = (source: string, step: unknown): string =>
  pipe(
    startOf(step),
    Option.map((start) => pipe(source, Str.slice(lineStart({ source, offset: start }), start))),
    Option.getOrElse(() => ""),
  );

const setupText = ({ source, inputs }: Rewrite, sample: unknown): string => {
  const prefix = prefixOf(source, sample);
  const pad = pipe(" ", Str.repeat(prefix.length));
  return pipe(
    [`${prefix}uses: ${pinned(SETUP_ACTION)}`, ...inputLines(inputs, pad)],
    Arr.map((line) => `${line}\n`),
    Arr.join(""),
  );
};

const removal = (source: string, step: unknown): Option.Option<Edit> =>
  Option.zipWith(startOf(step), endOf(step), (start, end) => ({
    start: lineStart({ source, offset: start }),
    end,
    text: "",
  }));

const replacement = (rewrite: Rewrite, step: unknown): Option.Option<Edit> =>
  Option.map(removal(rewrite.source, step), (edit) => ({
    ...edit,
    text: setupText(rewrite, step),
  }));

const insertion = (rewrite: Rewrite, items: readonly unknown[]): Option.Option<Edit> => {
  const offset = pipe(
    items,
    Arr.findFirst((step) => pipe(usesOf(step), Str.startsWith(CHECKOUT_USE))),
    Option.flatMap(endOf),
    Option.orElse(() =>
      pipe(
        Arr.head(items),
        Option.flatMap(startOf),
        Option.map((start) => lineStart({ source: rewrite.source, offset: start })),
      ),
    ),
  );
  return Option.zipWith(offset, Arr.head(items), (at, head) => ({
    start: at,
    end: at,
    text: setupText(rewrite, head),
  }));
};

const managedEdits = (rewrite: Rewrite, items: readonly unknown[]): readonly Edit[] => {
  const hasSetup = pipe(items, Arr.some(isSetup(rewrite.localSetups)));
  return pipe(
    items,
    Arr.filter(isManaged),
    Arr.map((step, index) => {
      if (index === FIRST && !hasSetup) {
        return replacement(rewrite, step);
      }
      return removal(rewrite.source, step);
    }),
    Arr.getSomes,
  );
};

/** @internal */
export const stepEdits = (rewrite: Rewrite): readonly Edit[] => {
  if (!isSeq(rewrite.steps)) {
    return [];
  }
  const items: readonly unknown[] = rewrite.steps.items;
  if (pipe(items, Arr.some(isManaged))) {
    return managedEdits(rewrite, items);
  }
  const needsSetup = pipe(items, Arr.some(runsVp));
  const hasSetup = pipe(items, Arr.some(isSetup(rewrite.localSetups)));
  if (needsSetup && !hasSetup) {
    return pipe(insertion(rewrite, items), Option.toArray);
  }
  return [];
};
