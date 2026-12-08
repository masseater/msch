import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expect, test } from "vite-plus/test";

import { isChecked, touchedBy } from "./compat-plan.ts";

/** Creates a temporary workspace directory holding the given package manifest. */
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

/**
 * Three workspaces where msch depends on node-repo and msch-extra stands alone.
 * @hime5 msch.test.compat-plan.reaches
 */
const REACHES = [
  { workspace: "libs/msch", closure: ["libs/msch", "libs/node-repo"] },
  { workspace: "libs/msch-extra", closure: ["libs/msch-extra"] },
  { workspace: "libs/node-repo", closure: ["libs/node-repo"] },
];

/**
 * Every workspace of the reach fixture.
 * @hime5 msch.test.compat-plan.all
 */
const ALL = ["libs/msch", "libs/msch-extra", "libs/node-repo"];

test("lists only the workspaces that hold a changed file", () => {
  expect(
    touchedBy(REACHES, ["libs/msch/src/cli.ts", ".github/workflows/verify.yml"]),
  ).toStrictEqual(["libs/msch"]);
});

test("lists the workspaces that depend on a changed workspace", () => {
  expect(touchedBy(REACHES, ["libs/node-repo/src/process.ts"])).toStrictEqual([
    "libs/msch",
    "libs/node-repo",
  ]);
});

test("lists every workspace when a root dependency or config file changed", () => {
  expect(touchedBy(REACHES, ["pnpm-lock.yaml"])).toStrictEqual(ALL);
  expect(touchedBy(REACHES, ["vite.config.ts"])).toStrictEqual(ALL);
});

test("lists nothing when only files outside the workspaces changed", () => {
  expect(touchedBy(REACHES, ["AGENTS.md", "docs/a.md"])).toStrictEqual([]);
});
