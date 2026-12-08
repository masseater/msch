import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";

import { jsonLookup, sent } from "./lookup.ts";
import type { Lookup } from "./lookup.ts";
import { manifestTexts } from "./manifest-texts.ts";
import { PUBLIC_REGISTRY, scopeOfName } from "./registries.ts";

/**
 * Scopes the repository publishes under, which are looked up on the public registry only.
 * @internal
 */
export interface PackageRoutes {
  readonly ownScopes: readonly string[];
}

/**
 * Collects the scopes of the packages this repository holds.
 * @internal
 */
export const packageRoutes = Effect.fn("packageRoutes")(function* packageRoutes(root: string) {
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

/**
 * Tells whether a package belongs to one of the repository's own scopes.
 * @internal
 */
export const isOwnPackage =
  ({ ownScopes }: PackageRoutes) =>
  (name: string): boolean =>
    Option.exists(scopeOfName(name), (scope) => Arr.contains(ownScopes, scope));

/**
 * Request for a package's full metadata from the public npm registry.
 * @internal
 */
export const packageLookup = (name: string): Lookup =>
  jsonLookup({ url: `${PUBLIC_REGISTRY}${Str.replace("/", "%2f")(name)}`, token: Option.none() });

/**
 * Media type that asks npm for the short install metadata of a package.
 * @hime5 msch.package-routes.abbreviated-media-type
 */
const ABBREVIATED = "application/vnd.npm.install-v1+json";

/**
 * Request for the short install metadata of a package, which is smaller than the full document.
 * @internal
 */
export const abbreviatedLookup = (name: string): Lookup => ({
  ...packageLookup(name),
  accept: ABBREVIATED,
});

/**
 * Fetches the short install metadata of a package from npm.
 * @internal
 */
export const abbreviatedPackument = (
  name: string,
): Effect.Effect<
  HttpClientResponse.HttpClientResponse,
  HttpClientError.HttpClientError,
  HttpClient.HttpClient
> => sent(abbreviatedLookup(name));
