import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkLinkedTools } from "./linked-tools.ts";

/** @hime5 msch.test.linked-tools.config */
const CONFIG =
  'export default { dependencies: { "acme/linked": { version: "1.0.0" }, "acme/tools": { version: "1.0.0", bin: ["left", "right"] } } };\n';

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkLinkedTools(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${repositoryFiles.relative(root, file)} ${rule}`),
  );
});

/** @hime5 msch.test.linked-tools.flags-tools-without-a-link */
const flagsToolsWithoutALink = Effect.gen(function* flagsToolsWithoutALink() {
  const found = yield* findingsFor({
    "vite.config.ts": CONFIG,
    "node_modules/.bin/linked": "",
    "node_modules/.bin/left": "",
  });

  expect(found).toStrictEqual(["node_modules/.bin/right unlinked-tool"]);
});

/** @hime5 msch.test.linked-tools.passes-without-tools */
const passesWithoutTools = Effect.gen(function* passesWithoutTools() {
  const linked = yield* findingsFor({ "vite.config.ts": "export default {};\n" });
  const noConfig = yield* findingsFor({ "README.md": "# x\n" });

  expect([linked, noConfig]).toStrictEqual([[], []]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "the tools in vite.config.ts are linked",
  (it) => {
    it.effect("flags a tool without a link in node_modules/.bin", () => flagsToolsWithoutALink);

    it.effect("passes a repository without tools", () => passesWithoutTools);
  },
);
