import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { expect, it } from "vite-plus/test";

import { stepsOf } from "./dispatch.ts";

const workspace = (
  name: string,
  dependencies: Readonly<Record<string, string>>,
): VersionedPackageJson => ({
  name,
  version: "1.0.0",
  dependencies,
});

it("waits only for due dependencies whose new version goes to npm", () => {
  const steps = stepsOf([
    {
      directory: "libs/msch",
      manifest: workspace("@r_masseater/msch", {
        "@r_masseater/fu4": "workspace:*",
        "@r_masseater/wism": "workspace:*",
        effect: "4.2.0",
      }),
      npm: true,
    },
    { directory: "libs/fu4", manifest: workspace("@r_masseater/fu4", {}), npm: true },
    { directory: "libs/wism", manifest: workspace("@r_masseater/wism", {}), npm: false },
  ]);

  expect(steps).toStrictEqual([
    { directory: "libs/msch", needs: ["libs/fu4"] },
    { directory: "libs/fu4", needs: [] },
    { directory: "libs/wism", needs: [] },
  ]);
});
