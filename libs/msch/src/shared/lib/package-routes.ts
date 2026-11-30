import { decodePackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Config, Context, Effect, Option, String as Str, pipe } from "effect";
import type { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";

import { jsonLookup, sent } from "./lookup.ts";
import type { Lookup } from "./lookup.ts";
import { manifestTexts } from "./manifest-texts.ts";
import { PUBLIC_REGISTRY, isPublicRegistry, ownerSettings, scopeOfName } from "./owner-settings.ts";

/** @internal */
export interface PackageRoutes {
  readonly ownScopes: readonly string[];
  readonly registry: string;
  readonly token: Option.Option<string>;
}

/** @internal */
export const PUBLIC_ROUTES: PackageRoutes = {
  ownScopes: [],
  registry: PUBLIC_REGISTRY,
  token: Option.none(),
};

const registryToken = (registry: string): Effect.Effect<Option.Option<string>> => {
  if (isPublicRegistry(registry)) {
    return Effect.succeedNone;
  }
  return Config.option(
    Config.String("NODE_AUTH_TOKEN").pipe(
      Config.orElse(() => Config.String("GH_TOKEN")),
      Config.orElse(() => Config.String("GITHUB_TOKEN")),
    ),
  ).pipe(Effect.orElseSucceed(() => Option.none<string>()));
};

/** @internal */
export const PackageRoutesOf = Context.Reference<PackageRoutes>("msch/PackageRoutesOf", {
  defaultValue: () => PUBLIC_ROUTES,
});

/** @internal */
export const packageRoutes = Effect.fn("packageRoutes")(function* packageRoutes(root: string) {
  const { scope, publishRegistry } = yield* ownerSettings(root);
  const manifests = yield* manifestTexts(root);
  const token = yield* registryToken(publishRegistry);
  const ownScopes = Arr.dedupe([
    scope,
    ...pipe(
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
  ]);
  const routes: PackageRoutes = { ownScopes, registry: publishRegistry, token };
  return routes;
});

/** @internal */
export const isOwnPackage =
  ({ ownScopes }: PackageRoutes) =>
  (name: string): boolean =>
    Option.exists(scopeOfName(name), (scope) => Arr.contains(ownScopes, scope));

/** @internal */
export const packageLookup =
  (routes: PackageRoutes) =>
  (name: string): Lookup => {
    const path = Str.replace("/", "%2f")(name);
    if (isOwnPackage(routes)(name)) {
      return jsonLookup({ url: `${routes.registry}${path}`, token: routes.token });
    }
    return jsonLookup({ url: `${PUBLIC_REGISTRY}${path}`, token: Option.none() });
  };

const ABBREVIATED = "application/vnd.npm.install-v1+json";

/** @internal */
export const abbreviatedLookup =
  (routes: PackageRoutes) =>
  (name: string): Lookup => ({ ...packageLookup(routes)(name), accept: ABBREVIATED });

/** @internal */
export const abbreviatedPackument =
  (routes: PackageRoutes) =>
  (
    name: string,
  ): Effect.Effect<
    HttpClientResponse.HttpClientResponse,
    HttpClientError.HttpClientError,
    HttpClient.HttpClient
  > =>
    sent(abbreviatedLookup(routes)(name));
