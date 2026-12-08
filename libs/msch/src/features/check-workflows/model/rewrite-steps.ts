import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { isMap, isNode, isSeq } from "yaml";

import { SETUP_ACTION, VERIFY_ACTION, pinned } from "./shared-actions.ts";
import { endOf, fieldOf, lineStart, scalarText, startOf, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/**
 * Uses value of the actions/cache steps, including restore and save, at any ref.
 * @hime5 msch.rewrite-steps.cache-use
 */
const CACHE_USE = /^actions\/cache(?:\/(?:restore|save))?@/u;

/**
 * Prefix of steps using the upstream Vite+ setup action, which the shared setup replaces.
 * @hime5 msch.rewrite-steps.setup-vp-use
 */
const SETUP_VP_USE = "voidzero-dev/setup-vp@";

/**
 * Prefix of checkout steps, after which a missing setup step is inserted.
 * @hime5 msch.rewrite-steps.checkout-use
 */
const CHECKOUT_USE = "actions/checkout@";

/**
 * Uses value of a repository's own composite action, capturing the action's name.
 * @hime5 msch.rewrite-steps.local-use
 */
const LOCAL_USE = /^(?:\$|\.)\/\.github\/actions\/(?<name>[^/@\s]+)$/u;

/**
 * Cache paths that the shared setup already caches, marking a cache step it replaces.
 * @hime5 msch.rewrite-steps.managed-path
 */
const MANAGED_PATH = /\.cache\/pnpm|vpa\/tools|\.cache\/msch|store-path/u;

/**
 * Shell commands that the shared setup already performs, such as installing dependencies or pruning
 * the pnpm store.
 * @hime5 msch.rewrite-steps.managed-run
 */
const MANAGED_RUN =
  /npm\.flatt\.tech|vp install --frozen-lockfile|pnpm store (?:path|prune)|\.cache\/pnpm\/v/u;

/**
 * Shell text invoking vp or vpx, which shows a job needs the toolchain set up.
 * @hime5 msch.rewrite-steps.vp-command
 */
const VP_COMMAND = /(?:^|[\s;&|(])vpx?\s/u;

/**
 * Inputs written on the shared setup step with their defaults, in the order they appear.
 * @hime5 msch.rewrite-steps.setup-inputs
 */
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

/**
 * One YAML indentation level used for the with block of the setup step.
 * @hime5 msch.rewrite-steps.indent
 */
const INDENT = "  ";

/**
 * Index of the first managed step, the one replaced by setup, and of an input's name in its pair.
 * @hime5 msch.rewrite-steps.first
 */
const FIRST = 0;

/**
 * A job's steps with the workflow text, the repository's local setup action names and the
 * workflow's own inputs.
 * @internal
 */
export interface Rewrite {
  readonly steps: unknown;
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
  readonly inputs: readonly string[];
}

/** Shell script of a step, or empty when it has none. */
const runOf = fieldOf("run");

/** Path a cache step caches, or empty when it is not one. */
const pathOf = (step: unknown): string =>
  pipe(
    Option.liftPredicate(step, isMap),
    Option.map((map) => scalarText(map.getIn(["with", "path"], true))),
    Option.getOrElse(() => ""),
  );

/** Tells whether a step does work the shared setup now does, so it should be removed. */
const isManaged = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(SETUP_VP_USE)) ||
  (CACHE_USE.test(usesOf(step)) && MANAGED_PATH.test(pathOf(step))) ||
  MANAGED_RUN.test(runOf(step));

/** Name of the repository's own composite action a step uses, if any. */
const localAction = (step: unknown): Option.Option<string> =>
  pipe(
    LOCAL_USE.exec(usesOf(step)),
    Option.fromNullishOr,
    Option.flatMapNullishOr(({ groups }) => groups),
    Option.flatMap(Rec.get("name")),
  );

/** Tells whether a step already runs the shared setup or a local wrapper of it. */
const isSetup =
  (localSetups: ReadonlySet<string>) =>
  (step: unknown): boolean =>
    pipe(usesOf(step), Str.startsWith(`${SETUP_ACTION}@`)) ||
    pipe(
      localAction(step),
      Option.exists((name) => localSetups.has(name)),
    );

/** Tells whether a step needs the Vite+ toolchain, through the verify action or a vp command. */
const runsVp = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(`${VERIFY_ACTION}@`)) || VP_COMMAND.test(runOf(step));

/** Looks up the value a step already passes for a setup input. */
type Given = (name: string) => Option.Option<string>;

/** Lookup that has no existing value for any input, so every input takes its default. */
const NOTHING_GIVEN: Given = () => Option.none();

/**
 * Value of one setup input: forwarded from the workflow's own input, kept from the old step, or its
 * default.
 */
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

/** The with block of the setup step, indented under it. */
const inputLines = (inputs: readonly string[], given: Given, pad: string): readonly string[] => [
  `${pad}with:`,
  ...pipe(
    SETUP_INPUTS,
    Arr.map((input) => `${pad}${INDENT}${input[FIRST]}: ${valueOf(inputs, given, input)}`),
  ),
];

/** Text before a step on its first line, such as the list dash, reused to align the new step. */
const prefixOf = (source: string, step: unknown): string =>
  pipe(
    startOf(step),
    Option.map((start) => pipe(source, Str.slice(lineStart({ source, offset: start }), start))),
    Option.getOrElse(() => ""),
  );

/** YAML of the shared setup step written in place of a given step. */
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

/** Edit deleting a step's lines. */
const removal = (source: string, step: unknown): Option.Option<Edit> =>
  Option.zipWith(startOf(step), endOf(step), (start, end) => ({
    start: lineStart({ source, offset: start }),
    end,
    text: "",
  }));

/** Edit replacing a step with the shared setup step. */
const replacement = (rewrite: Rewrite, step: unknown): Option.Option<Edit> =>
  Option.map(removal(rewrite.source, step), (edit) => ({
    ...edit,
    text: setupText(rewrite, step),
  }));

/**
 * Edit adding the shared setup step after checkout, or before the first step when there is no
 * checkout.
 */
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

/**
 * Removes steps the shared setup now covers, replacing the first with setup unless the job already
 * has it.
 */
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

/** Source text of a YAML value as written, quotes included. */
const quotedValue = (rewrite: Rewrite, node: unknown): Option.Option<string> =>
  pipe(
    Option.liftPredicate(node, isNode),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start, end]) => pipe(rewrite.source, Str.slice(start, end), Str.trim)),
  );

/**
 * Lookup of the inputs a local wrapper step already passes, so they carry over to the shared setup.
 */
const givenBy =
  (rewrite: Rewrite, step: unknown): Given =>
  (name) =>
    pipe(
      Option.liftPredicate(step, isMap),
      Option.flatMap((map) => Option.fromNullishOr(map.getIn(["with", name], true))),
      Option.flatMap((node) => quotedValue(rewrite, node)),
    );

/**
 * Replaces each step using a local wrapper of the setup with the shared setup, keeping its inputs.
 */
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

/**
 * Edits that bring a job onto the shared setup by replacing managed steps or inserting setup where
 * vp runs.
 */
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

/**
 * Edits that move a job's steps onto the shared setup, preferring to replace local wrappers when
 * there are any.
 * @internal
 */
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
