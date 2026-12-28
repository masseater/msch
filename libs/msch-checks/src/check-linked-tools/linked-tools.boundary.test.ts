import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Path, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkLinkedTools } from "./linked-tools.ts";

/** @hime5 msch.test.linked-tools.config */
const CONFIG =
  'export default { dependencies: { "acme/linked": { version: "1.0.0" }, "acme/tools": { version: "1.0.0", bin: ["left", "right", "old"] } } };\n';

/** @hime5 msch.test.linked-tools.link */
interface Link {
  readonly tool: string;
  readonly version: string;
  readonly bin: string;
}

const linkTool = Effect.fn(function* linkTool(root: string, { tool, version, bin }: Link) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "node_modules/.bin");
  const release = path.join(root, `tools/${tool}/${version}-${process.platform}-${process.arch}-0`);
  yield* fs.makeDirectory(directory, { recursive: true });
  yield* fs.makeDirectory(release, { recursive: true });
  yield* fs.writeFileString(path.join(release, bin), "");
  yield* fs.symlink(path.join(release, bin), path.join(directory, bin));
});

const findingsFor = Effect.fn(function* findingsFor(
  files: Readonly<Record<string, string>>,
  links: readonly Link[] = [],
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  yield* Effect.forEach(links, (link) => linkTool(root, link), {
    concurrency: 1,
    discard: true,
  });
  const problems = yield* checkLinkedTools(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${repositoryFiles.relative(root, file)} ${rule}`),
  );
});

/** @hime5 msch.test.linked-tools.flags-tools-without-a-link */
const flagsToolsWithoutALink = Effect.gen(function* flagsToolsWithoutALink() {
  const found = yield* findingsFor({ "vite.config.ts": CONFIG }, [
    { tool: "acme/linked", version: "1.0.0", bin: "linked" },
    { tool: "acme/tools", version: "1.0.0", bin: "left" },
    { tool: "acme/tools", version: "0.9.0", bin: "old" },
  ]);

  expect(found).toStrictEqual([
    "node_modules/.bin/right unlinked-tool",
    "node_modules/.bin/old unlinked-tool",
  ]);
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
    it.effect(
      "flags a tool without a link to its version in node_modules/.bin",
      () => flagsToolsWithoutALink,
    );

    it.effect("passes a repository without tools", () => passesWithoutTools);
  },
);
