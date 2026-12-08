import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import type { PublicEntry } from "#/shared/package/index.ts";

import { exportNamesOf, keptIn, never } from "./consumer-bundle.ts";
import type { BundleScope, Effectful, Kept } from "./consumer-bundle.ts";

/**
 * Rule reported when importing one export bundles modules it does not use because sideEffects is
 * undeclared.
 * @hime5 msch.side-effects.rule
 */
const RULE: RuleName = "side-effects";

/**
 * How many export bundles are built at once, since each runs rolldown.
 * @hime5 msch.side-effects.bundle-concurrency
 */
const BUNDLE_CONCURRENCY = 4;

/**
 * Zero: modules beyond the ideal must exceed it to count as excess, and the fallback offset for the
 * finding.
 * @hime5 msch.side-effects.start
 */
const START = 0;

/**
 * The single worst export named in the message, subtracted to count the others.
 * @hime5 msch.side-effects.first
 */
const FIRST = 1;

/**
 * Most extra packages named in a message before it says there are more.
 * @hime5 msch.side-effects.listed-packages
 */
const LISTED_PACKAGES = 4;

/**
 * Quoted manifest key the finding is placed on when present.
 * @hime5 msch.side-effects.side-effects-key
 */
const SIDE_EFFECTS_KEY = '"sideEffects"';

/**
 * Quoted manifest key the finding falls back to when sideEffects is absent.
 * @hime5 msch.side-effects.exports-key
 */
const EXPORTS_KEY = '"exports"';

/** A public entry with the bundling scope and side-effect predicate it is measured under. */
export interface Subject {
  readonly scope: BundleScope;
  readonly effectful: Effectful;
  readonly entry: PublicEntry;
}

/** How many extra modules and packages importing one export drags into a bundle. */
export interface Excess {
  readonly label: string;
  readonly member: string;
  readonly modules: number;
  readonly packages: readonly string[];
}

/** Difference between what a bundle keeps and what it would keep with no side effects. */
const beyond = (kept: Kept, ideal: Kept): Pick<Excess, "modules" | "packages"> => ({
  modules: Arr.difference(kept.modules, ideal.modules).length,
  packages: Arr.difference(kept.packages, ideal.packages),
});

/**
 * Measures the extra modules bundled when a consumer imports one export, yielding it only when
 * there are any.
 */
const memberExcess = Effect.fn("memberExcess")(function* memberExcess(
  { scope, effectful, entry }: Subject,
  member: string,
) {
  const consumer = { entry: entry.source, member: Option.some(member) };
  const input = { kind: "consumer", consumer } as const;
  const kept = yield* keptIn(scope, input, effectful);
  const ideal = yield* keptIn(scope, input, never);
  const extra = beyond(kept, ideal);
  return Option.liftPredicate(
    { label: entry.label, member, ...extra },
    ({ modules }) => modules > START,
  );
});

/** Measures the excess of every export of an entry. */
export const excessOf = Effect.fn("excessOf")(function* excessOf(subject: Subject) {
  const names = yield* exportNamesOf(subject.scope, subject.entry.source);
  const found = yield* Effect.forEach(names, (name) => memberExcess(subject, name), {
    concurrency: BUNDLE_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

/** Names the first few packages and notes when there are more. */
const listed = (names: readonly string[]): string => {
  const shown = pipe(names, Arr.take(LISTED_PACKAGES), Arr.join(", "));
  if (names.length > LISTED_PACKAGES) {
    return `${shown} and more`;
  }
  return shown;
};

/** Message clause naming the extra packages a bundle imports, empty when there are none. */
const importsOf = (packages: readonly string[]): string =>
  Arr.match(packages, {
    onEmpty: () => "",
    onNonEmpty: (names) => ` and imports ${listed(names)}`,
  });

/** Message sentence counting the other exports with the same problem. */
const othersOf = (total: number): string => {
  if (total <= FIRST) {
    return "";
  }
  return ` The same happens for ${String(total - FIRST)} other exports.`;
};

/** Explains the worst export's unused bundled modules and how declaring sideEffects fixes it. */
const messageOf = (worst: Excess, total: number): string =>
  `importing \`${worst.member}\` from \`${worst.label}\` also bundles ${String(worst.modules)} modules${importsOf(worst.packages)}, which it does not use.${othersOf(total)} Declare "sideEffects": false in package.json so that a bundler drops what nothing imports, and keep a module that must run for its effect out of the package.`;

/** Orders excesses so the one dragging in the most modules comes first. */
const largest = Order.mapInput(Order.flip(Order.Number), (excess: Excess) => excess.modules);

/** Offset of the sideEffects or exports key in a manifest, where the finding is placed. */
const keyIndex = (source: string): number =>
  pipe(
    Str.indexOf(SIDE_EFFECTS_KEY)(source),
    Option.orElse(() => Str.indexOf(EXPORTS_KEY)(source)),
    Option.getOrElse(() => START),
  );

/** A manifest's path and text with the excesses measured for its entries. */
export interface ExcessReport {
  readonly file: string;
  readonly source: string;
  readonly excesses: readonly Excess[];
}

/** Reports the worst export whose import bundles unused modules, one finding per package. */
export const sideEffectProblems = ({ file, source, excesses }: ExcessReport): readonly Problem[] =>
  pipe(
    excesses,
    Arr.sortBy(largest),
    Arr.head,
    Option.map((worst): Problem => ({
      file,
      ...positionOf(source)(keyIndex(source)),
      rule: RULE,
      message: messageOf(worst, excesses.length),
    })),
    Option.toArray,
  );
