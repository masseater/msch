import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Order, pipe } from "effect";
import { expect } from "vite-plus/test";

import { coreConcepts } from "./core-concepts.ts";

/** @hime5 msch.test.core-concepts.published */
const PUBLISHED = `{ "name": "@example-org/demo" }`;

/** @hime5 msch.test.core-concepts.private */
const PRIVATE = `{ "name": "@example-org/demo", "private": true }`;

const flaggedIn = Effect.fn(function* flaggedIn(files: Readonly<Record<string, string>>) {
  const found = yield* lintFiles(y8(), { files, settings: coreConcepts() });
  return pipe(
    found,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );
});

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
