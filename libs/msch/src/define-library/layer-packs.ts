import { isPlainRecord, mergeValue } from "@r_masseater/msch-workspace/merge-value";
import { Option, Record as Rec, pipe } from "effect";
import type { PackUserConfig } from "vite-plus/pack";

import { declarationHooks } from "./declaration-hooks.ts";

export type LibraryPack = Omit<PackUserConfig, "entry" | "exports">;

/** @hime5 msch.layer-packs.defaults */
const DEFAULTS: LibraryPack = {
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  dts: { generator: "tsrs" },
  publint: { strict: true },
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  outputOptions: { comments: { jsdoc: false } },
};

export const defaultPack = (directory: string): LibraryPack => ({
  ...DEFAULTS,
  hooks: declarationHooks(directory),
});

const isPack = (value: unknown): value is LibraryPack => isPlainRecord(value);

const asksForTheDefault = (base: unknown, own: unknown): boolean =>
  own === true && isPlainRecord(base);

export const layeredWith =
  (own: LibraryPack) =>
  (base: LibraryPack): LibraryPack => {
    const given: Readonly<Record<string, unknown>> = { ...own };
    const known: Readonly<Record<string, unknown>> = { ...base };
    return pipe(
      given,
      Rec.filter((value, key) => !asksForTheDefault(known[key], value)),
      (written) => mergeValue(known, written),
      Option.liftPredicate(isPack),
      Option.getOrElse(() => base),
    );
  };
