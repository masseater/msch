import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { pinnedCatalog } from "./pinned-catalog.ts";
import { rewriteDocument } from "./rewrite-document.ts";
import { callsIn, missingOf } from "./served-inputs.ts";
import { CACHE_WORKFLOW_SOURCE } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";
import { fixtureLayer, lines } from "./workflow-fixture.test.support.ts";

/** @hime5 msch.test.pinned-catalog.none No local setup actions. */
const NONE: ReadonlySet<string> = new Set();
/** @hime5 msch.test.pinned-catalog.nothing The count of required inputs that msch must leave unwritten. */
const NOTHING = 0;

/** @hime5 msch.test.pinned-catalog.setup-source A workflow msch rewrote onto the shared setup, to compare against the pinned inputs. */
const setupSource = rewriteDocument({
  source: lines("jobs:", "  verify:", "    steps:", "      - run: vp run ci"),
  localSetups: NONE,
}).source;

/** @hime5 msch.test.pinned-catalog.written-by-msch The inputs msch writes on the shared setup step. */
const writtenByMsch = [
  ...pipe(
    TEMPLATE_WORKFLOWS,
    Arr.map(({ source }) => source),
  ),
  CACHE_WORKFLOW_SOURCE,
  setupSource,
];

/** @hime5 msch.test.pinned-catalog.writes-every-pinned-input Checks that msch writes every required input of the shared setup at the pinned commit. */
const mschWritesEveryPinnedInput = Effect.gen(function* mschWritesEveryPinnedInput() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(import.meta.dirname, "../../../../../..");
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

layer(fixtureLayer)("the commit msch pins callers to", (it) => {
  it.effect(
    "requires no input that the workflows and setup step msch writes leave out",
    () => mschWritesEveryPinnedInput,
  );
});
