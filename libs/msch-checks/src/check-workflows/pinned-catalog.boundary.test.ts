import { layer } from "@effect/vitest";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Layer, Option, Record as Rec, pipe } from "effect";
import { afterEach, expect, vi } from "vite-plus/test";

import { pinnedCatalog } from "./pinned-catalog.ts";
import { rewriterWith } from "./rewrite-jobs/index.ts";
import { callsIn, missingOf } from "./served-inputs.ts";
import { CACHE_WORKFLOW_SOURCE } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";

/** @hime5 msch.test.pinned-catalog.fixture-layer */
const fixtureLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const rewrittenSource = (source: string): string =>
  pipe(
    rewriterWith([]).rewritten([{ file: "verify.yml", name: "verify", source }]),
    Arr.map(({ rewritten }) => rewritten.source),
    Arr.join(""),
  );

/** @hime5 msch.test.pinned-catalog.nothing */
const NOTHING = 0;

/** @hime5 msch.test.pinned-catalog.setup-source */
const setupSource = rewrittenSource(
  lines("jobs:", "  verify:", "    steps:", "      - run: vp run ci"),
);

/** @hime5 msch.test.pinned-catalog.written-by-msch */
const writtenByMsch = [
  ...pipe(
    TEMPLATE_WORKFLOWS,
    Arr.map(({ source }) => source),
  ),
  CACHE_WORKFLOW_SOURCE,
  setupSource,
];

/** @hime5 msch.test.pinned-catalog.writes-every-pinned-input */
const mschWritesEveryPinnedInput = Effect.gen(function* mschWritesEveryPinnedInput() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(import.meta.dirname, "../../../..");
  const catalog = yield* pinnedCatalog(root);
  const served = Option.getOrThrow(catalog);
  const missing = pipe(
    writtenByMsch,
    Arr.flatMap(callsIn),
    Arr.flatMap((call) =>
      pipe(
        Rec.get(served, call.target),
        Option.map(({ declared }) => missingOf(call, declared)),
        Option.filter(({ inputs, secrets }) => inputs.length + secrets.length > NOTHING),
        Option.map((left) => ({ uses: call.uses, ...left })),
        Option.toArray,
      ),
    ),
  );

  expect(Rec.keys(served)).toContain(".github/shared-actions/verify");
  expect(missing).toStrictEqual([]);
});

/** @hime5 msch.test.pinned-catalog.explicit-bare-only */
const explicitBareOnly = Effect.sync(() => {
  vi.stubEnv("GIT_CONFIG_COUNT", "1");
  vi.stubEnv("GIT_CONFIG_KEY_0", "safe.bareRepository");
  vi.stubEnv("GIT_CONFIG_VALUE_0", "explicit");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

layer(fixtureLayer)("the commit msch pins callers to", (it) => {
  it.effect(
    "requires no input that the workflows and setup step msch writes leave out",
    () => mschWritesEveryPinnedInput,
  );

  it.effect("is read where git only opens bare repositories named explicitly", () =>
    explicitBareOnly.pipe(Effect.andThen(mschWritesEveryPinnedInput)),
  );
});
