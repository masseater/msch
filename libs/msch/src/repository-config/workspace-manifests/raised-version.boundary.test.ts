import { layer } from "@effect/vitest";
import { INSTALLED_LOCK_FILE, SELF_NAME } from "@r_masseater/msch-vocabulary";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer, Path, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

/** @hime5 msch.test.raised-version.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.raised-version.task */
const TASK = "fmt";

/** @hime5 msch.test.raised-version.hit */
const HIT = "cache hit, replaying";

/** @hime5 msch.test.raised-version.miss */
const MISS = "cache miss";

const kitWith = (version: string, description: string): string =>
  `{
  "name": "@demo/kit",
  "version": "${version}",
  "description": "${description}"
}
`;

/** @hime5 msch.test.raised-version.kit-file */
const KIT_FILE = "libs/kit/package.json";

/** @hime5 msch.test.raised-version.files */
const FILES = {
  ".gitignore": "node_modules\n",
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "package.json": '{\n  "name": "fixture",\n  "private": true,\n  "type": "module"\n}\n',
  "vite.config.ts": `import { defineConfig } from "${SELF_NAME}";\n\nexport default defineConfig();\n`,
  [KIT_FILE]: kitWith("1.0.0", "A kit."),
  [INSTALLED_LOCK_FILE]: 'lockfileVersion: "9.0"\n',
};

const formatted = Effect.fn(function* formatted(root: string) {
  const path = yield* Path.Path;
  const vp = path.join(import.meta.dirname, "..", "..", "..", "node_modules", ".bin", "vp");
  const handle = yield* ChildProcess.make(vp, ["run", TASK], {
    cwd: root,
    extendEnv: true,
    env: { VP_REMOTE_CACHE: "off" },
    stdin: "ignore",
    stderr: "ignore",
  });
  return yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
}, Effect.scoped);

/** @hime5 msch.test.raised-version.reruns-for-other-changes */
const rerunsForOtherChanges = Effect.gen(function* rerunsForOtherChanges() {
  const path = yield* Path.Path;
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith(FILES);
  yield* fixtures.symlink(
    path.join(import.meta.dirname, "..", "..", ".."),
    path.join(root, "node_modules", SELF_NAME),
  );
  const formattedWith = (version: string, description: string): ReturnType<typeof formatted> =>
    fixtures
      .writeFile(path.join(root, KIT_FILE), kitWith(version, description))
      .pipe(Effect.andThen(() => formatted(root)));
  yield* formatted(root);
  const raised = yield* formattedWith("2.0.0", "A kit.");
  const described = yield* formattedWith("2.0.0", "The kit.");

  expect(raised).toContain(HIT);
  expect(described).toContain(MISS);
}).pipe(Effect.scoped);

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "the formatting check, started outside every other cached task,",
  (it) => {
    it.effect(
      "is replayed after a raise of a version and runs again after another change of a package.json",
      () => rerunsForOtherChanges,
      TIMEOUT,
    );
  },
);
