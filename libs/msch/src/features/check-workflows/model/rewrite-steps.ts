import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { isMap, isNode, isSeq } from "yaml";

import { SETUP_ACTION, VERIFY_ACTION, pinned } from "./shared-actions.ts";
import { endOf, fieldOf, lineStart, scalarText, startOf, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.rewrite-steps.cache-use Uses value of the actions/cache steps, including restore and save, at any ref. */
const CACHE_USE = /^actions\/cache(?:\/(?:restore|save))?@/u;

/** @hime5 msch.rewrite-steps.setup-vp-use Prefix of steps using the upstream Vite+ setup action, which the shared setup replaces. */
const SETUP_VP_USE = "voidzero-dev/setup-vp@";

/** @hime5 msch.rewrite-steps.checkout-use Prefix of checkout steps, after which a missing setup step is inserted. */
const CHECKOUT_USE = "actions/checkout@";

/** @hime5 msch.rewrite-steps.local-use Uses value of a repository's own composite action, capturing the action's name. */
const LOCAL_USE = /^(?:\$|\.)\/\.github\/actions\/(?<name>[^/@\s]+)$/u;

/** @hime5 msch.rewrite-steps.managed-path Cache paths that the shared setup already caches, marking a cache step it replaces. */
const MANAGED_PATH = /\.cache\/pnpm|vpa\/tools|\.cache\/msch|store-path/u;

/** @hime5 msch.rewrite-steps.managed-run Shell commands that the shared setup already performs, such as installing dependencies or pruning the pnpm store. */
const MANAGED_RUN =
  /npm\.flatt\.tech|vp install --frozen-lockfile|pnpm store (?:path|prune)|\.cache\/pnpm\/v/u;

/** @hime5 msch.rewrite-steps.vp-command Shell text invoking vp or vpx, which shows a job needs the toolchain set up. */
const VP_COMMAND = /(?:^|[\s;&|(])vpx?\s/u;

/** @hime5 msch.rewrite-steps.setup-inputs Inputs written on the shared setup step with their defaults, in the order they appear. */
const SETUP_INPUTS: readonly (readonly [string, string])[] = [
  ["cache", '"true"'],
  ["save", '"false"'],
  ["session-path", '"true"'],
  ["native", '"false"'],
  ["tools", '""'],
  ["rust-cache", '"false"'],
  ["sccache", '"false"'],
  ["telemetry", '"false"'],
];

/** @hime5 msch.rewrite-steps.indent One YAML indentation level used for the with block of the setup step. */
const INDENT = "  ";

/** @hime5 msch.rewrite-steps.first Index of the first managed step, the one replaced by setup, and of an input's name in its pair. */
const FIRST = 0;

/** @internal */
export interface Rewrite {
  readonly steps: unknown;
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
  readonly setupDefaults: SetupDefaults;
  readonly inputs: readonly string[];
}

export type SetupDefaults = ReadonlyMap<string, ReadonlyMap<string, string>>;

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

type Given = (name: string) => Option.Option<string>;

const NOTHING_GIVEN: Given = () => Option.none();

const valueOf = (
  inputs: readonly string[],
  given: Given,
  [name, fallback]: readonly [string, string],
): string => {
  if (pipe(inputs, Arr.contains(name))) {
    return `\${{ inputs.${name} }}`;
  }
  return Option.getOrElse(given(name), () => fallback);
};

const inputLines = (inputs: readonly string[], given: Given, pad: string): readonly string[] => [
  `${pad}with:`,
  ...pipe(
    SETUP_INPUTS,
    Arr.map((input) => `${pad}${INDENT}${input[FIRST]}: ${valueOf(inputs, given, input)}`),
  ),
];

const prefixOf = (source: string, step: unknown): string =>
  pipe(
    startOf(step),
    Option.map((start) => pipe(source, Str.slice(lineStart({ source, offset: start }), start))),
    Option.getOrElse(() => ""),
  );

const setupText = (
  { source, inputs }: Rewrite,
  sample: unknown,
  given: Given = NOTHING_GIVEN,
): string => {
  const prefix = prefixOf(source, sample);
  const pad = pipe(" ", Str.repeat(prefix.length));
  return pipe(
    [`${prefix}uses: ${pinned(SETUP_ACTION)}`, ...inputLines(inputs, given, pad)],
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

const quotedValue = (rewrite: Rewrite, node: unknown): Option.Option<string> =>
  pipe(
    Option.liftPredicate(node, isNode),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start, end]) => pipe(rewrite.source, Str.slice(start, end), Str.trim)),
  );

const wrapperDefault = (rewrite: Rewrite, step: unknown, name: string): Option.Option<string> =>
  pipe(
    localAction(step),
    Option.flatMapNullishOr((action) => rewrite.setupDefaults.get(action)),
    Option.flatMapNullishOr((defaults) => defaults.get(name)),
  );

const givenBy =
  (rewrite: Rewrite, step: unknown): Given =>
  (name) =>
    pipe(
      Option.liftPredicate(step, isMap),
      Option.flatMap((map) => Option.fromNullishOr(map.getIn(["with", name], true))),
      Option.flatMap((node) => quotedValue(rewrite, node)),
      Option.orElse(() => wrapperDefault(rewrite, step, name)),
    );

const wrapperEdits = (rewrite: Rewrite, items: readonly unknown[]): readonly Edit[] =>
  pipe(
    items,
    Arr.filter((step) =>
      pipe(
        localAction(step),
        Option.exists((name) => rewrite.localSetups.has(name)),
      ),
    ),
    Arr.map((step) =>
      Option.map(removal(rewrite.source, step), (edit) => ({
        ...edit,
        text: setupText(rewrite, step, givenBy(rewrite, step)),
      })),
    ),
    Arr.getSomes,
  );

const setupEdits = (rewrite: Rewrite, items: readonly unknown[]): readonly Edit[] => {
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

/** @internal */
export const stepEdits = (rewrite: Rewrite): readonly Edit[] => {
  if (!isSeq(rewrite.steps)) {
    return [];
  }
  const items: readonly unknown[] = rewrite.steps.items;
  return Arr.match(wrapperEdits(rewrite, items), {
    onEmpty: () => setupEdits(rewrite, items),
    onNonEmpty: (wrappers) => wrappers,
  });
};
