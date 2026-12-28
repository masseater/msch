import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { unresolvedFrom } from "./unresolved-imports.ts";

/** @hime5 msch.unresolved-imports.test.files */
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
  "node_modules/lazy/package.json":
    '{ "name": "lazy", "type": "module", "exports": "./index.js" }\n',
  "node_modules/lazy/index.js": `export const negotiate = () => import("kerberos");\n`,
  "hooks/lazy.ts": `import { negotiate } from "lazy";\n\nconsole.log(negotiate);\n`,
  "node_modules/guarded/package.json": '{ "name": "guarded", "exports": "./index.js" }\n',
  "node_modules/guarded/index.js":
    'let mask = null;\ntry {\n  mask = require("bufferutil");\n} catch {}\nmodule.exports = { mask };\n',
  "node_modules/native/package.json": '{ "name": "native", "exports": "./index.js" }\n',
  "node_modules/native/index.js": 'module.exports = require("./native.linux-x64-gnu.node");\n',
  "node_modules/native/native.linux-x64-gnu.node": "\u007FELF",
  "hooks/native.ts": `import native from "native";\n\nconsole.log(native);\n`,
  "hooks/guarded.ts": `import guarded from "guarded";\n\nconsole.log(guarded);\n`,
};

/** @hime5 msch.unresolved-imports.test.names-missing */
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

/** @hime5 msch.unresolved-imports.test.passes-resolved */
const passesWhenEveryImportResolves = Effect.gen(function* passesWhenEveryImportResolves() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith(FILES);
  const missing = yield* unresolvedFrom([files.join(root, "hooks/whole.ts")]);

  expect(missing).toStrictEqual([]);
});

/** @hime5 msch.unresolved-imports.test.leaves-out-lazy */
const leavesOutImportsMadeOnlyWhenCalled = Effect.gen(
  function* leavesOutImportsMadeOnlyWhenCalled() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith(FILES);
    const missing = yield* unresolvedFrom([files.join(root, "hooks/lazy.ts")]);

    expect(missing).toStrictEqual([]);
  },
);

/** @hime5 msch.unresolved-imports.test.leaves-out-guarded */
const leavesOutRequiresThatCatchTheirFailure = Effect.gen(
  function* leavesOutRequiresThatCatchTheirFailure() {
    const files = yield* RepositoryFiles;
    const root = yield* directoryWith(FILES);
    const missing = yield* unresolvedFrom([files.join(root, "hooks/guarded.ts")]);

    expect(missing).toStrictEqual([]);
  },
);

/** @hime5 msch.unresolved-imports.test.leaves-native */
const leavesNativeAddonsToNode = Effect.gen(function* leavesNativeAddonsToNode() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith(FILES);
  const missing = yield* unresolvedFrom([files.join(root, "hooks/native.ts")]);

  expect(missing).toStrictEqual([]);
});

layer(fixtureLayer)("unresolved imports", (it) => {
  it.effect(
    "names the packages that an entry or an installed dependency imports but node_modules lacks",
    () => namesThePackagesThatCannotBeResolved,
  );

  it.effect("reports nothing when every import resolves", () => passesWhenEveryImportResolves);

  it.effect(
    "leaves out a package that a dependency imports with import() only when a function runs, since loading the hook does not need it",
    () => leavesOutImportsMadeOnlyWhenCalled,
  );

  it.effect(
    "leaves out a package that a dependency requires inside try, since the dependency runs without it",
    () => leavesOutRequiresThatCatchTheirFailure,
  );

  it.effect(
    "accepts a dependency that loads a native addon, which Node.js reads without a bundler",
    () => leavesNativeAddonsToNode,
  );
});
