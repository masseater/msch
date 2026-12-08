import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import type { PublicEntry } from "#/shared/package/index.ts";

import { exportNamesOf, keptIn, never } from "./consumer-bundle.ts";
import type { BundleScope, Effectful, Kept } from "./consumer-bundle.ts";

/** @hime5 msch.side-effects.rule Rule reported when importing one export bundles modules it does not use because sideEffects is undeclared. */
const RULE: RuleName = "side-effects";

/** @hime5 msch.side-effects.bundle-concurrency How many export bundles are built at once, since each runs rolldown. */
const BUNDLE_CONCURRENCY = 4;

/** @hime5 msch.side-effects.start Zero: modules beyond the ideal must exceed it to count as excess, and the fallback offset for the finding. */
const START = 0;

/** @hime5 msch.side-effects.first The single worst export named in the message, subtracted to count the others. */
const FIRST = 1;

/** @hime5 msch.side-effects.listed-packages Most extra packages named in a message before it says there are more. */
const LISTED_PACKAGES = 4;

/** @hime5 msch.side-effects.side-effects-key Quoted manifest key the finding is placed on when present. */
const SIDE_EFFECTS_KEY = '"sideEffects"';

/** @hime5 msch.side-effects.exports-key Quoted manifest key the finding falls back to when sideEffects is absent. */
const EXPORTS_KEY = '"exports"';

export interface Subject {
  readonly scope: BundleScope;
  readonly effectful: Effectful;
  readonly entry: PublicEntry;
}

export interface Excess {
  readonly label: string;
  readonly member: string;
  readonly modules: number;
  readonly packages: readonly string[];
}

const beyond = (kept: Kept, ideal: Kept): Pick<Excess, "modules" | "packages"> => ({
  modules: Arr.difference(kept.modules, ideal.modules).length,
  packages: Arr.difference(kept.packages, ideal.packages),
});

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

export const excessOf = Effect.fn("excessOf")(function* excessOf(subject: Subject) {
  const names = yield* exportNamesOf(subject.scope, subject.entry.source);
  const found = yield* Effect.forEach(names, (name) => memberExcess(subject, name), {
    concurrency: BUNDLE_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

const listed = (names: readonly string[]): string => {
  const shown = pipe(names, Arr.take(LISTED_PACKAGES), Arr.join(", "));
  if (names.length > LISTED_PACKAGES) {
    return `${shown} and more`;
  }
  return shown;
};

const importsOf = (packages: readonly string[]): string =>
  Arr.match(packages, {
    onEmpty: () => "",
    onNonEmpty: (names) => ` and imports ${listed(names)}`,
  });

const othersOf = (total: number): string => {
  if (total <= FIRST) {
    return "";
  }
  return ` The same happens for ${String(total - FIRST)} other exports.`;
};

const messageOf = (worst: Excess, total: number): string =>
  `importing \`${worst.member}\` from \`${worst.label}\` also bundles ${String(worst.modules)} modules${importsOf(worst.packages)}, which it does not use.${othersOf(total)} Declare "sideEffects": false in package.json so that a bundler drops what nothing imports, and keep a module that must run for its effect out of the package.`;

const largest = Order.mapInput(Order.flip(Order.Number), (excess: Excess) => excess.modules);

const keyIndex = (source: string): number =>
  pipe(
    Str.indexOf(SIDE_EFFECTS_KEY)(source),
    Option.orElse(() => Str.indexOf(EXPORTS_KEY)(source)),
    Option.getOrElse(() => START),
  );

export interface ExcessReport {
  readonly file: string;
  readonly source: string;
  readonly excesses: readonly Excess[];
}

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
