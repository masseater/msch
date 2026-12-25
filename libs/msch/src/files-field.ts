import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { ancestors, trimSlashes, withoutPrefix } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Predicate, String as Str, flow, pipe } from "effect";

/** @hime5 msch.files-field.negation */
const NEGATION = "!";

const isNegated = Str.startsWith(NEGATION);

const rooted = flow(
  withoutPrefix(NEGATION),
  withoutPrefix("./"),
  trimSlashes({ leading: true, trailing: true }),
);

const coveredBy = (entries: readonly string[]): ((path: string) => boolean) => {
  const isListed = pipe(entries, Arr.map(rooted), matcher);
  return (path) => pipe(ancestors(path), Arr.prepend(path), Arr.some(isListed));
};

const listedIn = (files: readonly string[]): ((path: string) => boolean) => {
  const isListed = pipe(files, Arr.filter(Predicate.not(isNegated)), coveredBy);
  const isLeftOut = pipe(files, Arr.filter(isNegated), coveredBy);
  return (path) => path === PACKAGE_JSON_FILE || (isListed(path) && !isLeftOut(path));
};

/** @internal */
export const shippedBy = (files: readonly string[] | undefined): ((target: string) => boolean) =>
  pipe(
    Option.fromUndefinedOr(files),
    Option.map(listedIn),
    Option.map((isListed) => flow(rooted, isListed)),
    Option.getOrElse(() => () => true),
  );
