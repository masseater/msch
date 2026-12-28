import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { PUBLIC_REGISTRY } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { jsonLookup } from "#/lookup/index.ts";
import { manifestTexts } from "#/manifest-texts/index.ts";
import { scopeOfName } from "#/registries/index.ts";

type Lookup = ReturnType<typeof jsonLookup>;

/**
 * @hime5 msch-workspace.package-routes.route-table
 */
interface PackageRoutes {
  readonly ownScopes: readonly string[];
}

/** @internal */
export const packageRoutes = Effect.fn(function* packageRoutes(root: string) {
  const manifests = yield* manifestTexts(root);
  const ownScopes = Arr.dedupe(
    pipe(
      manifests,
      Arr.flatMap(({ text }) =>
        pipe(
          decodePackageJson(text),
          Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
          Option.flatMap(scopeOfName),
          Option.toArray,
        ),
      ),
    ),
  );
  const routes: PackageRoutes = { ownScopes };
  return routes;
});

/** @internal */
export const isOwnPackage =
  ({ ownScopes }: PackageRoutes) =>
  (name: string): boolean =>
    Option.exists(scopeOfName(name), (scope) => Arr.contains(ownScopes, scope));

/** @internal */
export const packageLookup = (name: string): Lookup =>
  jsonLookup({ url: `${PUBLIC_REGISTRY}${Str.replace("/", "%2f")(name)}`, token: Option.none() });

/** @hime5 msch.package-routes.abbreviated-media-type */
const ABBREVIATED = "application/vnd.npm.install-v1+json";

/** @internal */
export const abbreviatedLookup = (name: string): Lookup => ({
  ...packageLookup(name),
  accept: ABBREVIATED,
});
