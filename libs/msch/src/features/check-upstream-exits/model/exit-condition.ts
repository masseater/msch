import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Match, Option, String as Str, pipe } from "effect";
import semver from "semver";

import type { Registry } from "#/shared/lib/registry-releases.ts";

/**
 * How a newer upstream release must treat a dependency for the deviation to end: drop it, allow a
 * range or require one.
 */
export type Relation = "drops" | "allows" | "requires";

/** Condition met once the override no longer changes the install. */
export interface Unused {
  readonly kind: "unused";
}

/** Condition met once the registry has a release in the given range. */
export interface Published {
  readonly kind: "published";
  readonly registry: Registry;
  readonly name: string;
  readonly range: string;
}

/** Condition met once an upstream release drops, allows or requires a given dependency. */
export interface Declares {
  readonly kind: "declares";
  readonly registry: Registry;
  readonly name: string;
  readonly relation: Relation;
  readonly dependency: string;
  readonly range: string;
}

/** Condition met once a GitHub issue or pull request closes. */
export interface Closed {
  readonly kind: "closed";
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
}

/** When a deviation from an upstream package can go back to the official package. */
export type ExitCondition = Unused | Published | Declares | Closed;

/**
 * Separator between alternative conditions in an exit comment.
 * @hime5 msch.exit-condition.alternative
 */
const ALTERNATIVE = " || ";

/**
 * Condition word that means the override can go once it changes nothing.
 * @hime5 msch.exit-condition.unused
 */
const UNUSED = "unused";

/**
 * Range recorded for a drops condition, which names no version.
 * @hime5 msch.exit-condition.any-range
 */
const ANY_RANGE = "*";

/**
 * Matches an exit comment and captures its condition text.
 * @hime5 msch.exit-condition.exit-comment
 */
const EXIT_COMMENT = /^#?\s*exit:\s*(?<condition>.*?)\s*$/u;

/**
 * Pattern of a package name, scoped or not.
 * @hime5 msch.exit-condition.package
 */
const PACKAGE = String.raw`(?:@[^\s/@]+\/)?[^\s@]+`;

/**
 * Matches a condition on an npm or crates release, either a published range or a dependency it
 * drops, allows or requires.
 * @hime5 msch.exit-condition.registry-condition
 */
const REGISTRY_CONDITION = new RegExp(
  String.raw`^(?<registry>npm|crate):(?<name>${PACKAGE})(?:@(?<range>.+)| (?<relation>drops|allows|requires) (?<dependency>${PACKAGE})(?:@(?<dependencyRange>.+))?)$`,
  "u",
);

/**
 * Matches a condition on a GitHub issue or pull request by owner, repository and number.
 * @hime5 msch.exit-condition.github-condition
 */
const GITHUB_CONDITION = /^github:(?<owner>[\w.-]+)\/(?<repo>[\w.-]+)#(?<number>[1-9]\d*)$/u;

/**
 * Lists the condition forms msch exits can check, for findings that ask for one.
 * @hime5 msch.exit-condition.grammar
 */
export const GRAMMAR =
  "`unused`, `npm:<package>@<range>`, `npm:<package> drops <dependency>`, `npm:<package> allows <dependency>@<range>`, `npm:<package> requires <dependency>@<range>` (the same forms with `crate:`), or `github:<owner>/<repo>#<number>`, joined with ` || `";

/** Tells whether text names a package registry msch can query. */
const isRegistry = (value: string): value is Registry => value === "npm" || value === "crate";

/** Tells whether text is a dependency relation a condition can state. */
const isRelation = (value: string): value is Relation =>
  value === "drops" || value === "allows" || value === "requires";

/** Keeps a semver range only if it parses. */
const validRange = (range: string): Option.Option<string> =>
  Option.liftPredicate(range, (candidate) => semver.validRange(candidate) !== null);

/** Package a registry condition is about. */
interface Subject {
  readonly registry: Registry;
  readonly name: string;
}

/**
 * Reads a drops, allows or requires condition, which needs a range unless it drops the dependency.
 */
const declared = (subject: Subject, found: RegExpExecArray): Option.Option<ExitCondition> => {
  const relation = Option.filter(groupOf("relation")(found), isRelation);
  const dependency = groupOf("dependency")(found);
  const range = groupOf("dependencyRange")(found);
  if (Option.isNone(relation) || Option.isNone(dependency)) {
    return Option.none();
  }
  const base = {
    kind: "declares",
    ...subject,
    relation: relation.value,
    dependency: dependency.value,
  } as const;
  if (relation.value === "drops") {
    return Option.match(range, {
      onNone: () => Option.some({ ...base, range: ANY_RANGE }),
      onSome: () => Option.none(),
    });
  }
  return pipe(
    range,
    Option.flatMap(validRange),
    Option.map((valid): ExitCondition => ({ ...base, range: valid })),
  );
};

/** Reads a condition on an npm or crates release. */
const registryCondition = (text: string): Option.Option<ExitCondition> => {
  const found = REGISTRY_CONDITION.exec(text);
  if (found === null) {
    return Option.none();
  }
  const subject = Option.all({
    registry: Option.filter(groupOf("registry")(found), isRegistry),
    name: groupOf("name")(found),
  });
  const range = groupOf("range")(found);
  const conditionOf = (resolved: Subject): Option.Option<ExitCondition> =>
    Option.match(range, {
      onNone: () => declared(resolved, found),
      onSome: (published) =>
        Option.map(validRange(published), (valid): ExitCondition => ({
          kind: "published",
          ...resolved,
          range: valid,
        })),
    });
  return pipe(subject, Option.flatMap(conditionOf));
};

/** Reads a condition on a GitHub issue or pull request closing. */
const githubCondition = (text: string): Option.Option<ExitCondition> => {
  const found = GITHUB_CONDITION.exec(text);
  const issueNumber = pipe(groupOf("number")(found), Option.map(Number));
  return pipe(
    Option.all({
      owner: groupOf("owner")(found),
      repo: groupOf("repo")(found),
      number: issueNumber,
    }),
    Option.map((issue): ExitCondition => ({ kind: "closed", ...issue })),
  );
};

/** Reads one alternative of an exit comment. */
const alternativeOf = (text: string): Option.Option<ExitCondition> => {
  if (text === UNUSED) {
    return Option.some({ kind: "unused" });
  }
  return Option.orElse(registryCondition(text), () => githubCondition(text));
};

/** Reads every alternative of an exit comment, failing if any one is not a form msch can check. */
export const parseCondition = (text: string): Option.Option<readonly ExitCondition[]> =>
  pipe(
    Str.split(text, ALTERNATIVE),
    Arr.map((alternative) => alternativeOf(Str.trim(alternative))),
    Option.all,
  );

/** Takes the condition text out of an exit comment. */
export const exitTextOf = (comment: string): Option.Option<string> =>
  groupOf("condition")(EXIT_COMMENT.exec(Str.trim(comment)));

/** Writes a dependency condition back in comment form. */
const describeDeclares = (condition: Declares): string => {
  const subject = `${condition.registry}:${condition.name} ${condition.relation} ${condition.dependency}`;
  if (condition.relation === "drops") {
    return subject;
  }
  return `${subject}@${condition.range}`;
};

/** Writes a condition back in the form an exit comment uses. */
export const describeCondition = (condition: ExitCondition): string =>
  Match.value(condition).pipe(
    Match.discriminatorsExhaustive("kind")({
      unused: () => UNUSED,
      published: ({ registry, name, range }) => `${registry}:${name}@${range}`,
      declares: describeDeclares,
      closed: ({ owner, repo, number }) => `github:${owner}/${repo}#${String(number)}`,
    }),
  );

/** Tells whether a condition is met only when the override changes nothing. */
export const isUnused = (condition: ExitCondition): boolean => condition.kind === "unused";
