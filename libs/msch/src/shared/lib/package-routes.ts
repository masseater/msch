import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";

import { jsonLookup, sent } from "./lookup.ts";
import type { Lookup } from "./lookup.ts";
import { manifestTexts } from "./manifest-texts.ts";
import { PUBLIC_REGISTRY, scopeOfName } from "./registries.ts";

/** @internal */
export interface PackageRoutes {
  readonly ownScopes: readonly string[];
}

/** @internal */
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

/** @internal */
export const isOwnPackage =
  ({ ownScopes }: PackageRoutes) =>
  (name: string): boolean =>
    Option.exists(scopeOfName(name), (scope) => Arr.contains(ownScopes, scope));

/** @internal */
export const packageLookup = (name: string): Lookup =>
  jsonLookup({ url: `${PUBLIC_REGISTRY}${Str.replace("/", "%2f")(name)}`, token: Option.none() });

/** @hime5 msch.package-routes.abbreviated-media-type Media type that asks npm for the short install metadata of a package. */
const ABBREVIATED = "application/vnd.npm.install-v1+json";

/** @internal */
export const abbreviatedLookup = (name: string): Lookup => ({
  ...packageLookup(name),
  accept: ABBREVIATED,
});

/** @internal */
export const abbreviatedPackument = (
  name: string,
): Effect.Effect<
  HttpClientResponse.HttpClientResponse,
  HttpClientError.HttpClientError,
  HttpClient.HttpClient
> => sent(abbreviatedLookup(name));
