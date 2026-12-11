import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expect } from "vite-plus/test";

import { isChecked } from "./compat-plan.ts";

const workspaceWith = Effect.fn("workspaceWith")(function* workspaceWith(manifest: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-compat-" });
  yield* fs.writeFileString(path.join(directory, "package.json"), manifest);
  return directory;
});

layer(nodeServicesLayer)("isChecked", (it) => {
  it.effect("skips a private workspace that has no version", () =>
    Effect.gen(function* check() {
      const directory = yield* workspaceWith('{"name":"root","private":true}');
      const checked = yield* isChecked(directory);

      expect(checked).toBe(false);
    }).pipe(Effect.scoped),
  );
});
