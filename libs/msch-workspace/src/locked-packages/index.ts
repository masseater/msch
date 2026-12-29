import { parse } from "@pnpm/deps.path";
import { lockedPackageIds } from "@r_masseater/pnpm-files/pnpm";
import { Array as Arr, Effect, Option, pipe } from "effect";

const pairOf = (id: string): Option.Option<readonly [string, string]> => {
  const { name, version } = parse(id);
  return Option.all([Option.fromNullishOr(name), Option.fromNullishOr(version)]);
};

/** @internal */
export const lockedPackages = Effect.fn(function* lockedPackages(root: string) {
  const ids = yield* lockedPackageIds(root).pipe(Effect.orElseSucceed(() => Option.none()));
  return pipe(
    Option.getOrElse(ids, (): readonly string[] => []),
    Arr.map(pairOf),
    Arr.getSomes,
  );
});
