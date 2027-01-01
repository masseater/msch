import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { cargoInputs } from "./cargo-inputs.ts";

/** @hime5 msch.test.cargo-inputs.awaited */
const awaited = Effect.gen(function* awaited() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages: []\n",
    "tools/nested/Cargo.lock": "version = 4\n",
    "tools/nested/src/lib.rs": "",
  });
  const inputs = yield* Effect.promise(() =>
    cargoInputs({ directory: files.join(root, "tools/nested") }),
  );

  expect([...inputs]).toStrictEqual([
    { auto: true },
    { pattern: "!tools/nested/target/**", base: "workspace" },
  ]);
});

layer(fixtureLayer)("cargoInputs", (it) => {
  it.effect("gives a vite.config.ts that awaits it the inputs of a cargo task", () => awaited);
});
