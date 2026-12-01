import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { Array as Arr, Order } from "effect";
import { expect, it } from "vite-plus/test";

import { dependentsOf } from "./consumers.ts";

const manifestOf = (
  name: string,
  dependencies: Readonly<Record<string, string>>,
): Readonly<{ manifest: VersionedPackageJson }> => ({
  manifest: { name, version: "1.0.0", dependencies },
});

const KNOWN = {
  "@scope/core": manifestOf("@scope/core", {}),
  "@scope/engine": manifestOf("@scope/engine", { "@scope/core": "workspace:*" }),
  "@scope/tool": manifestOf("@scope/tool", { "@scope/engine": "workspace:*" }),
  "@scope/other": manifestOf("@scope/other", {}),
};

it("reaches every workspace that depends on the changed one, directly or through another", () => {
  expect(Arr.sort(dependentsOf(KNOWN)(["@scope/core"]), Order.String)).toStrictEqual([
    "@scope/core",
    "@scope/engine",
    "@scope/tool",
  ]);
});

it("stays on the changed workspace when nothing depends on it", () => {
  expect(dependentsOf(KNOWN)(["@scope/other"])).toStrictEqual(["@scope/other"]);
});
