import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { checkRepository } from "@r_masseater/y8";
import { Array as Arr, Effect, FileSystem, Order, Path, Record as Rec, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

import { coreConcepts } from "./core-concepts.ts";

/** @hime5 msch.test.core-concepts.published */
const PUBLISHED = `{ "name": "@example-org/demo" }`;

/** @hime5 msch.test.core-concepts.private */
const PRIVATE = `{ "name": "@example-org/demo", "private": true }`;

const flaggedIn = Effect.fn(function* flaggedIn(tree: Readonly<Record<string, string>>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  for (const [name, text] of Rec.toEntries(tree)) {
    yield* fileSystem.makeDirectory(path.dirname(path.join(root, name)), { recursive: true });
    yield* fileSystem.writeFileString(path.join(root, name), text);
  }
  yield* spawner.string(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
  const outcome = yield* checkRepository({
    key: "y8",
    root,
    configFiles: [],
    settings: coreConcepts(),
    arguments: [],
  });
  return pipe(
    outcome.findings,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );
}, Effect.scoped);

layer(nodeServices)("coreConcepts", (it) => {
  it.effect("reports a published README without a filled Core Concepts section", () =>
    Effect.gen(function* reported() {
      const flagged = yield* flaggedIn({
        "libs/missing/package.json": PUBLISHED,
        "libs/missing/README.md": "# demo\n\nDoes one thing.\n",
        "libs/empty/package.json": PUBLISHED,
        "libs/empty/README.md": "# demo\n\n## Core Concepts\n\n## Usage\n\nRun it.\n",
        "libs/filled/package.json": PUBLISHED,
        "libs/filled/README.md": "# demo\n\n## Core Concepts\n\n- **Thing**: what it does.\n",
      });

      expect(Arr.sort(flagged, Order.String)).toStrictEqual([
        "msch/readme-core-concepts libs/empty/README.md",
        "msch/readme-core-concepts libs/missing/README.md",
      ]);
    }),
  );

  it.effect("leaves private packages and other documents alone", () =>
    Effect.gen(function* ignored() {
      const flagged = yield* flaggedIn({
        "package.json": PRIVATE,
        "README.md": "# demo\n",
        "libs/demo/package.json": PUBLISHED,
        "libs/demo/docs/README.md": "# docs\n",
        "libs/demo/NOTES.md": "# notes\n",
      });

      expect(flagged).toStrictEqual([]);
    }),
  );
});
