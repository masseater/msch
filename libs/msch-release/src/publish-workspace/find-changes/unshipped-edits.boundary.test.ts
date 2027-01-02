import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  changedRepositoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer, Record as Rec, String as Str } from "effect";

import { withoutUnshippedEdits } from "./unshipped-edits.ts";

/** @hime5 msch.test.unshipped-edits.range */
const RANGE = { since: "HEAD~1", head: "HEAD" } as const;

/** @hime5 msch.test.unshipped-edits.message */
const MESSAGE = "chore: change";

/** @hime5 msch.test.unshipped-edits.config */
const CONFIG = "libs/kit/vite.config.ts";

/** @hime5 msch.test.unshipped-edits.manifest */
const MANIFEST = "libs/kit/package.json";

/** @hime5 msch.test.unshipped-edits.source */
const SOURCE = "libs/kit/src/index.ts";

/** @hime5 msch.test.unshipped-edits.old-config */
const OLD_CONFIG = `import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { withOtelEnv } from "@r_masseater/workers-otel/lapse";
import { defineConfig } from "vite-plus";

const inputs = [...LOCKED.input, "assets/**"];

const banner = "kit";

export default defineConfig(
  withOtelEnv({
    presets: { "published-library": { installSize: "0 B" } },
    pack: await library({ directory: import.meta.dirname, banner }),
    run: {
      tasks: {
        test: { command: "vp test run", cache: LOCKED },
        build: { command: "vp pack", cache: { input: inputs } },
      },
    },
    test: { include: ["src/**/*.test.ts"] },
  }),
);
`;

/** @hime5 msch.test.unshipped-edits.old-manifest */
const OLD_MANIFEST = `{
  "name": "kit",
  "version": "1.0.0",
  "bugs": { "url": "https://github.com/acme/kit/issues" },
  "peerDependencies": { "effect": "^4.0.0" }
}
`;

/** @hime5 msch.test.unshipped-edits.old-files */
const OLD_FILES = {
  [CONFIG]: OLD_CONFIG,
  [MANIFEST]: OLD_MANIFEST,
  [SOURCE]: "export const answer = 42;\n",
};

/** @hime5 msch.test.unshipped-edits.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 msch.test.unshipped-edits.change */
interface Change {
  readonly from?: Files;
  readonly to: Files;
}

const expectShipped = Effect.fn(function* expectShipped(
  { from = OLD_FILES, to }: Change,
  expected: readonly string[],
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* changedRepositoryWith(from, to);
  yield* fixtures.commitAll(root);
  yield* fixtures.commit(root);
  const entries = [{ message: MESSAGE, files: Rec.keys(to) }];
  const left = yield* withoutUnshippedEdits(entries, RANGE, root);
  deepStrictEqual(left, [{ message: MESSAGE, files: expected }]);
}, Effect.scoped);

const configWith = (from: string, to: string): Files => ({
  [CONFIG]: Str.replaceAll(from, to)(OLD_CONFIG),
});

const manifestWith = (from: string, to: string): Files => ({
  [MANIFEST]: Str.replaceAll(from, to)(OLD_MANIFEST),
});

/** @hime5 msch.test.unshipped-edits.services */
const services = Layer.merge(fixtureLayer, nodeServicesLayer);

layer(services)("edits that change nothing in the published package", (it) => {
  it.effect("drops a config where only the test task or the cache of the tasks changed", () =>
    Effect.gen(function* dropsCache() {
      yield* expectShipped({ to: configWith("LOCKED", "OTHER") }, []);
      yield* expectShipped({ to: configWith("assets/**", "fonts/**") }, []);
      yield* expectShipped({ to: configWith("vp test run", "vp test run --coverage") }, []);
    }),
  );

  it.effect("drops a config where only the settings of the checks and the tests changed", () =>
    Effect.gen(function* dropsChecks() {
      yield* expectShipped({ to: configWith("0 B", "5 MB") }, []);
      yield* expectShipped({ to: configWith("src/**/*.test.ts", "test/**/*.test.ts") }, []);
    }),
  );

  it.effect("drops a config that is only written in another notation", () =>
    expectShipped({ to: configWith('"kit"', "'kit'") }, []),
  );

  it.effect("keeps a config whose build changed", () =>
    Effect.gen(function* keepsBuild() {
      yield* expectShipped({ to: configWith("banner })", "banner, dts: false })") }, [CONFIG]);
      yield* expectShipped({ to: configWith('"kit"', '"other"') }, [CONFIG]);
      yield* expectShipped({ to: configWith("vp pack", "vp pack --minify") }, [CONFIG]);
      yield* expectShipped({ to: configWith("withOtelEnv", "withOtherEnv") }, [CONFIG]);
    }),
  );

  it.effect("keeps a config that is new or does not parse", () =>
    Effect.gen(function* keepsUnknown() {
      yield* expectShipped({ from: { [SOURCE]: "" }, to: { [CONFIG]: OLD_CONFIG } }, [CONFIG]);
      yield* expectShipped({ to: configWith("defineConfig(", "defineConfig((") }, [CONFIG]);
    }),
  );

  it.effect("drops a manifest where only the address for bug reports changed", () =>
    Effect.gen(function* dropsBugs() {
      yield* expectShipped({ to: manifestWith("acme/kit/issues", "acme/all/issues") }, []);
      yield* expectShipped({ to: manifestWith("^4.0.0", "^4.2.0") }, [MANIFEST]);
    }),
  );

  it.effect("keeps every other file", () =>
    expectShipped(
      { to: { ...configWith("LOCKED", "OTHER"), [SOURCE]: "export const answer = 43;\n" } },
      [SOURCE],
    ),
  );
});
