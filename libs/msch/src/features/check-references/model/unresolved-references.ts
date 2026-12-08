import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { describeReference, linksIn, referenceOf } from "@r_masseater/y8";
import type { LinkAt, Reference } from "@r_masseater/y8";
import { Array as Arr, Effect, HashMap, Option, pipe } from "effect";

import { markdownTexts } from "./markdown-texts.ts";
import { resolveReference } from "./resolve-reference.ts";
import type { Outcome } from "./resolve-reference.ts";

/**
 * How many distinct references are resolved against their remotes at once, to keep lookups fast
 * without flooding the services.
 * @hime5 msch.unresolved-references.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * A link in a Markdown file whose target was found broken or could not be checked, with the reason.
 * @internal
 */
export interface UnresolvedReference {
  readonly file: string;
  readonly line: number;
  readonly reference: string;
  readonly outcome: "broken" | "unchecked";
  readonly reason: string;
}

/** A parsed reference together with the file and line where a link names it. */
interface Occurrence {
  readonly file: string;
  readonly line: number;
  readonly reference: Reference;
}

/** Keeps the links whose destination parses as a reference, with where each appears. */
const occurrencesIn = (links: readonly LinkAt[]): readonly Occurrence[] =>
  pipe(
    links,
    Arr.flatMap(({ path, line, destination }) =>
      pipe(
        referenceOf(destination),
        Option.map((reference): Occurrence => ({ file: path, line, reference })),
        Option.toArray,
      ),
    ),
  );

/** Where a reference appears, with the reference written as text. */
interface Place {
  readonly file: string;
  readonly line: number;
  readonly reference: string;
}

/** Turns a lookup outcome into a report for its place unless the reference was found. */
const unresolvedAt =
  (place: Place) =>
  (outcome: Outcome): Option.Option<UnresolvedReference> => {
    if (outcome.kind === "found") {
      return Option.none();
    }
    return Option.some({ ...place, outcome: outcome.kind, reason: outcome.reason });
  };

/** Reports an occurrence when the shared lookup of its reference did not find it. */
const unresolvedOf =
  (outcomes: HashMap.HashMap<string, Outcome>) =>
  ({ file, line, reference }: Occurrence): readonly UnresolvedReference[] => {
    const described = describeReference(reference);
    return pipe(
      outcomes,
      HashMap.get(described),
      Option.flatMap(unresolvedAt({ file, line, reference: described })),
      Option.toArray,
    );
  };

/**
 * Resolves every reference linked from the repository's Markdown, looking each distinct one up
 * once, and returns the occurrences that are broken or unchecked.
 * @internal
 */
export const unresolvedReferences = Effect.fn("unresolvedReferences")(
  function* unresolvedReferences(root: string) {
    const files = yield* RepositoryFiles;
    const texts = yield* markdownTexts(root);
    const links = yield* linksIn(
      pipe(
        texts,
        Arr.map(({ file, source }) => ({ path: files.relative(root, file), text: source })),
      ),
    );
    const occurrences = occurrencesIn(links);
    const distinct = pipe(
      occurrences,
      Arr.dedupeWith(
        (left, right) => describeReference(left.reference) === describeReference(right.reference),
      ),
      Arr.map(({ reference }) => reference),
    );
    const resolved = yield* Effect.forEach(
      distinct,
      (reference) =>
        Effect.map(
          resolveReference(reference),
          (outcome) => [describeReference(reference), outcome] as const,
        ),
      { concurrency: LOOKUP_CONCURRENCY },
    );
    const outcomes = HashMap.fromIterable(resolved);
    return pipe(occurrences, Arr.flatMap(unresolvedOf(outcomes)));
  },
);
