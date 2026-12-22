import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { loadConfig } from "@r_masseater/vpa";
import { Effect, FileSystem, Path } from "effect";
import { expect } from "vite-plus/test";

import { callerDirectory } from "./config-root.ts";

/** @hime5 msch.test.config-root.entry-file */
const ENTRY_FILE = "config-root.ts";

/** @hime5 msch.test.config-root.directory-of-config-file */
const findsDirectoryOfConfigFile = Effect.gen(function* findsDirectoryOfConfigFile() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-config-root-" });
  const entry = path.join(import.meta.dirname, ENTRY_FILE);
  yield* fs.writeFileString(
    path.join(root, "package.json"),
    '{ "name": "demo", "type": "module" }\n',
  );
  yield* fs.writeFileString(
    path.join(root, "vite.config.ts"),
    `import { callerDirectory } from "${entry}";\nexport default { base: callerDirectory([]) };\n`,
  );
  const config = yield* loadConfig(root);

  expect(config).toHaveProperty(["values", "base"], root);
}).pipe(Effect.scoped);

/** @hime5 msch.test.config-root.skips-own-files */
const skipsOwnFiles = Effect.sync(() => {
  const found = callerDirectory([import.meta.filename]);

  expect(found).not.toBe(import.meta.dirname);
});

layer(nodeServicesLayer)("callerDirectory", (it) => {
  it.effect(
    "returns the directory of the config file, not the working directory",
    () => findsDirectoryOfConfigFile,
  );

  it.effect("skips the files it is told are its own", () => skipsOwnFiles);
});
