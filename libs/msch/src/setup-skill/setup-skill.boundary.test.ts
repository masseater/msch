import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { readWorkspaceManifest } from "@r_masseater/kestrion/pnpm";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

/** @hime5 msch.test.setup-skill.fallow-packages */
const FALLOW_PACKAGES = ["fallow", "fallow-type-aware"];

const majorOf = (version: string): string => {
  const [major] = Str.split(".")(version);
  return major;
};

layer(nodeServicesLayer)("the setup of set-up-msch-repository", (it) => {
  it.effect("installs the major version of fallow that this repository runs", () =>
    Effect.gen(function* checkFallowVersion() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const own = path.resolve(import.meta.dirname, "..", "..");
      const skill = yield* fs.readFileString(
        path.join(own, "skills", "set-up-msch-repository", "SKILL.md"),
      );
      const manifest = yield* readWorkspaceManifest(path.resolve(own, "..", ".."));
      const versions = pipe(
        manifest,
        Option.flatMapNullishOr(({ catalogs = {} }) => catalogs["stack"]),
        Option.getOrThrow,
      );
      const requests = pipe(
        FALLOW_PACKAGES,
        Arr.map((name) => `${name}@${majorOf(versions[name] ?? "")}`),
      );

      expect(skill).toContain(` ${Arr.join(requests, " ")} `);
    }),
  );
});
