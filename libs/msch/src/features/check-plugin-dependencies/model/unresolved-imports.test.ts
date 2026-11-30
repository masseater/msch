import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { unresolvedFrom } from "./unresolved-imports.ts";

const FILES = {
  "hooks/start.ts": `import { loaded } from "dep";\nimport { readFileSync } from "node:fs";\nimport { helper } from "./lib.ts";\n\nconsole.log(loaded, helper, readFileSync);\n`,
  "hooks/lib.ts": "export const helper = 1;\n",
  "hooks/stop.ts": `import { sub } from "@scope/absent/sub";\n\nconsole.log(sub);\n`,
  "node_modules/dep/package.json": '{ "name": "dep", "type": "module", "exports": "./index.js" }\n',
  "node_modules/dep/index.js": `import { optional } from "missing-peer";\n\nexport const loaded = optional;\n`,
  "node_modules/whole/package.json":
    '{ "name": "whole", "type": "module", "exports": "./index.js" }\n',
  "node_modules/whole/index.js": "export const complete = 1;\n",
  "hooks/whole.ts": `import { complete } from "whole";\n\nconsole.log(complete);\n`,
};

const namesThePackagesThatCannotBeResolved = Effect.gen(
  function* namesThePackagesThatCannotBeResolved() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith(FILES);
    const missing = yield* unresolvedFrom([
      files.join(root, "hooks/start.ts"),
      files.join(root, "hooks/stop.ts"),
    ]);
    expect(missing).toStrictEqual(["@scope/absent", "missing-peer"]);
  },
);

const passesWhenEveryImportResolves = Effect.gen(function* passesWhenEveryImportResolves() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith(FILES);
  const missing = yield* unresolvedFrom([files.join(root, "hooks/whole.ts")]);
  expect(missing).toStrictEqual([]);
});

layer(fixtureLayer)("unresolved imports", (it) => {
  it.effect(
    "names the packages that an entry or an installed dependency imports but node_modules lacks",
    () => namesThePackagesThatCannotBeResolved,
  );
  it.effect("reports nothing when every import resolves", () => passesWhenEveryImportResolves);
});
