import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isNode, isSeq } from "yaml";

import { indexFrom } from "#/text-position.ts";

import { SETUP_ACTION, VERIFY_ACTION, pinned } from "./shared-actions.ts";
import { endOf, fieldOf, lineStart, scalarText, startOf, usesOf } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.rewrite-steps.cache-use */
const CACHE_USES = ["actions/cache@", "actions/cache/restore@", "actions/cache/save@"] as const;

/** @hime5 msch.rewrite-steps.setup-vp-use */
const SETUP_VP_USE = "voidzero-dev/setup-vp@";

/** @hime5 msch.rewrite-steps.checkout-use */
const CHECKOUT_USE = "actions/checkout@";

/** @hime5 msch.rewrite-steps.local-use */
const LOCAL_USE_PREFIXES = ["./.github/actions/", "$/.github/actions/"] as const;

/** @hime5 msch.rewrite-steps.managed-path */
const MANAGED_PATHS = [".cache/pnpm", "vpa/tools", ".cache/msch", "store-path"] as const;

/** @hime5 msch.rewrite-steps.managed-run */
const MANAGED_RUNS = [
  "npm.flatt.tech",
  "vp install --frozen-lockfile",
  "pnpm store path",
  "pnpm store prune",
  ".cache/pnpm/v",
] as const;

/** @hime5 msch.rewrite-steps.vp-command */
const VP_COMMANDS = ["vp", "vpx"] as const;

/** @hime5 msch.rewrite-steps.setup-inputs */
const SETUP_INPUTS: readonly (readonly [string, string])[] = [
  ["cache", '"true"'],
  ["save", '"false"'],
  ["session-path", '"true"'],
  ["native", '"false"'],
  ["tools", '""'],
  ["rust-cache", '"false"'],
  ["sccache", '"false"'],
  ["telemetry", '"false"'],
  ["playwright", '""'],
];

/** @hime5 msch.rewrite-steps.indent */
const INDENT = "  ";

/** @hime5 msch.rewrite-steps.first */
const FIRST = 0;

/**
 * @hime5 msch.rewrite-steps.rewrite
 * @internal
 */
export interface Rewrite {
  readonly steps: unknown;
  readonly source: string;
  readonly localSetups: ReadonlySet<string>;
  readonly setupDefaults: SetupDefaults;
  readonly inputs: readonly string[];
}

/** @hime5 msch.rewrite-steps.setup-defaults */
export type SetupDefaults = ReadonlyMap<string, ReadonlyMap<string, string>>;

const runOf = fieldOf("run");

const pathOf = (step: unknown): string =>
  pipe(
    Option.liftPredicate(step, isMap),
    Option.map((map) => scalarText(map.getIn(["with", "path"], true))),
    Option.getOrElse(() => ""),
  );

const isCacheUse = (uses: string): boolean =>
  pipe(
    CACHE_USES,
    Arr.some((prefix) => Str.startsWith(prefix)(uses)),
  );

const isManagedPath = (path: string): boolean =>
  pipe(
    MANAGED_PATHS,
    Arr.some((part) => Str.includes(part)(path)),
  );

const isManagedRun = (run: string): boolean =>
  pipe(
    MANAGED_RUNS,
    Arr.some((part) => Str.includes(part)(run)),
  );

const isWhitespace = (char: string): boolean =>
  char === " " || char === "\t" || char === "\n" || char === "\r";

const isCommandBoundary = (char: string): boolean =>
  isWhitespace(char) || char === ";" || char === "&" || char === "|" || char === "(";

/** @hime5 msch.rewrite-steps.scan-start */
const SCAN_START = 0;

/** @hime5 msch.rewrite-steps.scan-step */
const SCAN_STEP = 1;

const isCommandAt = (run: string, cmd: string, at: number): boolean => {
  const beforeOk =
    at === SCAN_START || Option.exists(Str.charAt(at - SCAN_STEP)(run), isCommandBoundary);
  const afterOk = Option.exists(Str.charAt(at + cmd.length)(run), isWhitespace);
  return beforeOk && afterOk;
};

const hasCommandOccurrence = (run: string, cmd: string): boolean => {
  let cursor = SCAN_START;
  while (cursor < run.length) {
    const found = indexFrom(run, cmd, cursor);
    if (Option.isNone(found)) {
      return false;
    }
    if (isCommandAt(run, cmd, found.value)) {
      return true;
    }
    cursor = found.value + SCAN_STEP;
  }
  return false;
};

const hasVpCommand = (run: string): boolean =>
  pipe(
    VP_COMMANDS,
    Arr.some((cmd) => hasCommandOccurrence(run, cmd)),
  );

const isManaged = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(SETUP_VP_USE)) ||
  (isCacheUse(usesOf(step)) && isManagedPath(pathOf(step))) ||
  isManagedRun(runOf(step));

const localAction = (step: unknown): Option.Option<string> => {
  const uses = usesOf(step);
  return pipe(
    LOCAL_USE_PREFIXES,
    Arr.findFirst((prefix) => Str.startsWith(prefix)(uses)),
    Option.map((prefix) => Str.slice(prefix.length)(uses)),
    Option.filter(
      (name) =>
        Str.isNonEmpty(name) &&
        !Str.includes("/")(name) &&
        !Str.includes("@")(name) &&
        !Str.includes(" ")(name) &&
        !Str.includes("\t")(name) &&
        !Str.includes("\n")(name),
    ),
  );
};

const isSetup =
  (localSetups: ReadonlySet<string>) =>
  (step: unknown): boolean =>
    pipe(usesOf(step), Str.startsWith(`${SETUP_ACTION}@`)) ||
    pipe(
      localAction(step),
      Option.exists((name) => localSetups.has(name)),
    );

const runsVp = (step: unknown): boolean =>
  pipe(usesOf(step), Str.startsWith(`${VERIFY_ACTION}@`)) || hasVpCommand(runOf(step));

/** @hime5 msch.rewrite-steps.given */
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
