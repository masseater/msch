import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Schema } from "effect";
import { expect } from "vite-plus/test";

import { workspacePins } from "./workspace-pins.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const parseUnknown = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const pinsFor = Effect.fn("pinsFor")(function* pinsFor(published: unknown) {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({
    "package.json": yield* stringifyUnknown({ name: "root", private: true }),
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "libs/published/package.json": yield* stringifyUnknown(published),
    "libs/node-repo/package.json": yield* stringifyUnknown({
      name: "@own/node-repo",
      version: "0.15.0",
    }),
    "libs/adopt/package.json": yield* stringifyUnknown({ name: "@own/adopt", version: "0.53.0" }),
  });
  const text = yield* workspacePins(files.join(root, "libs/published"), root);
  return yield* parseUnknown(text);
});

/** @hime5 msch.workspace-pins.test.pins-workspace-entries */
const pinsWorkspaceEntries = Effect.gen(function* pinsWorkspaceEntries() {
  const pins = yield* pinsFor({
    name: "@own/published",
    version: "1.0.0",
    dependencies: { "@own/node-repo": "workspace:*", yaml: "2.0.0" },
    peerDependencies: { "@own/adopt": "workspace:*", "@own/gone": "workspace:*" },
    devDependencies: { "@own/adopt": "0.52.0" },
  });

  expect(pins).toStrictEqual({
    dependencies: { "@own/node-repo": "0.15.0" },
    peerDependencies: { "@own/adopt": "0.53.0" },
  });
});

/** @hime5 msch.workspace-pins.test.leaves-out-missing-sections */
const leavesOutMissingSections = Effect.gen(function* leavesOutMissingSections() {
  const pins = yield* pinsFor({ name: "@own/published", version: "1.0.0" });

  expect(pins).toStrictEqual({});
});

layer(fixtureLayer)("workspace pins", (it) => {
  it.effect(
    "pins every workspace:* dependency and peer to the version of the workspace with that name",
    () => pinsWorkspaceEntries.pipe(Effect.scoped),
  );

  it.effect("leaves out a section the manifest does not have", () =>
    leavesOutMissingSections.pipe(Effect.scoped),
  );
});
