import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/** @hime5 msch.bundled-peer-floor.test.rule */
const RULE = "dependency-peer-floor";

/** @hime5 msch.bundled-peer-floor.test.sources */
type Sources = Readonly<Record<string, string>>;

const reported = Effect.fn(function* reported(accepts: string, sources: Sources) {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "devDependencies": { "@r_masseater/utils": "0.1.9" },
  "peerDependencies": { "effect": "${accepts}" }
}
`,
    "libs/cli/node_modules/@r_masseater/utils/package.json":
      '{ "name": "@r_masseater/utils", "version": "0.1.9", "peerDependencies": { "effect": "^4.2.0" } }\n',
    ...sources,
  });
  const problems = yield* checkPublishedManifests(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === RULE),
    Arr.map(({ line, message }) => `${String(line)} ${message}`),
  );
});

/** @hime5 msch.bundled-peer-floor.test.finding */
const FINDING =
  '4 lists "@r_masseater/utils" in devDependencies and packs it into dist, and it needs effect@^4.2.0 while this package accepts effect@^4.1.0. A consumer on an older effect runs the packed code on a version it does not support. Raise the lower bound of effect in peerDependencies to one that ^4.2.0 accepts.';

layer(fixtureLayer)("devDependencies packed into dist accept the peers of the package", (it) => {
  it.effect.each([
    {
      name: "flags one that a source file imports",
      accepts: "^4.1.0",
      sources: { "libs/cli/src/index.ts": 'export { cut } from "@r_masseater/utils/text";\n' },
      expected: [FINDING],
    },
    {
      name: "flags one that the pack settings always bundle",
      accepts: "^4.1.0",
      sources: {
        "libs/cli/vite.config.ts":
          'export default { pack: { deps: { alwaysBundle: ["@r_masseater/utils"] } } };\n',
      },
      expected: [FINDING],
    },
    {
      name: "passes one that only a test imports",
      accepts: "^4.1.0",
      sources: { "libs/cli/src/index.test.ts": 'import { cut } from "@r_masseater/utils";\n' },
      expected: [],
    },
    {
      name: "passes one that only another package imports",
      accepts: "^4.1.0",
      sources: { "libs/other/src/index.ts": 'import { cut } from "@r_masseater/utils";\n' },
      expected: [],
    },
    {
      name: "passes one whose peer accepts the lower bound",
      accepts: "^4.2.1",
      sources: { "libs/cli/src/index.ts": 'export { cut } from "@r_masseater/utils";\n' },
      expected: [],
    },
  ])("$name", ({ accepts, sources, expected }) =>
    Effect.gen(function* checks() {
      const found = yield* reported(accepts, sources);

      expect(found).toStrictEqual(expected);
    }),
  );
});
