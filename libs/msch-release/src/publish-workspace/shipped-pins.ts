import { RUNTIME_SECTIONS, NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { firstInstalled, sameScope } from "@r_masseater/msch-checks/check-published-manifest";
import { PUBLIC_REGISTRY } from "@r_masseater/msch-vocabulary";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { HttpClient } from "effect/http";

import type { raiseFor } from "./raise.ts";

type Package = Parameters<typeof raiseFor>[0];
type PackageJson = Parameters<typeof optionalPeerNames>[0];

const taggedError = Schema.TaggedError;

/** @internal */
export class PublishedManifestUnreadable extends taggedError<
  PublishedManifestUnreadable,
  { readonly brand: unique symbol }
>()("PublishedManifestUnreadable", { message: Schema.String }) {}

/**
 * @hime5 msch.shipped-pins.shipped
 * @internal
 */
export interface Shipped {
  readonly pack: Package;
  readonly pins: Readonly<Record<string, string>>;
  readonly installed: Readonly<Record<string, string>>;
}

const isPinned =
  (pack: Package) =>
  (name: string): boolean =>
    Arr.contains(pack.requires, name) || sameScope(pack.name, name);

const pinsIn = (pack: Package, manifest: PackageJson): Readonly<Record<string, string>> =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
    Arr.filter(([name]) => isPinned(pack)(name)),
    Rec.fromEntries,
  );

const installedVersion = Effect.fn(function* installedVersion(pack: Package, name: string) {
  const installed = yield* firstInstalled([`${pack.directory}/${NODE_MODULES_DIRECTORY}/${name}`]);
  return pipe(
    installed,
    Option.flatMap(({ manifest }) => Option.fromUndefinedOr(manifest.version)),
    Option.map((version): readonly [string, string] => [name, version]),
  );
});

const installedOf = Effect.fn(function* installedOf(pack: Package, names: readonly string[]) {
  const found = yield* Effect.all(
    pipe(
      names,
      Arr.filter((name) => !Arr.contains(pack.requires, name)),
      Arr.dedupe,
      Arr.map((name) => installedVersion(pack, name)),
    ),
    { concurrency: "unbounded" },
  );
  return Rec.fromEntries(Arr.getSomes(found));
});

const writtenNames = (pack: Package): readonly string[] =>
  pipe(
    Option.toArray(decodePackageJson(pack.text)),
    Arr.flatMap((manifest) => Rec.keys(pinsIn(pack, manifest))),
  );

/** @internal */
export const shippedOf = Effect.fn(function* shippedOf(pack: Package) {
  const client = yield* HttpClient.HttpClient;
  const url = `${PUBLIC_REGISTRY}${Str.replace("/", "%2f")(pack.name)}/${pack.base}`;
  const response = yield* HttpClient.filterStatusOk(client).get(url);
  const text = yield* response.text;
  const manifest = decodePackageJson(text);
  if (Option.isNone(manifest)) {
    return yield* PublishedManifestUnreadable.make({
      message: `npm returned a manifest of ${pack.name}@${pack.base} at ${url} that msch cannot read`,
    });
  }
  const pins = pinsIn(pack, manifest.value);
  const installed = yield* installedOf(pack, [...Rec.keys(pins), ...writtenNames(pack)]);
  return { pack, pins, installed } satisfies Shipped;
});
