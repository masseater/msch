import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe, Record as Rec, Ref, Schema, String as Str } from "effect";
import type { Scope } from "effect";
import { expect } from "vite-plus/test";

import { cachedScanText } from "./file-results.ts";

/** @hime5 msch.test.file-results.installed-files */
const INSTALLED_FILES = {
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  "node_modules/.modules.yaml": "{}\n",
} as const;

/** @hime5 msch.test.file-results.settle-time */
const SETTLE_TIME = "20 millis";

/** @hime5 msch.test.file-results.counted-files */
const COUNTED_FILES = { "a.txt": "alpha\n", "b.txt": "beta\n" } as const;

/** @hime5 msch.test.file-results.edited-name */
const EDITED_NAME = "b.txt";

/** @hime5 msch.test.file-results.edited-text */
const EDITED_TEXT = "beta, edited\n";

/** @hime5 msch.test.file-results.lengths-json */
const LengthsJson = Schema.Finite.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 msch.test.file-results.counted-run */
interface CountedRun {
  readonly lengths: readonly number[];
  readonly computed: readonly string[];
}

const countedRun = Effect.fn(function* countedRun(
  root: string,
): Effect.fn.Return<CountedRun, never, RepositoryFiles> {
  const files = yield* RepositoryFiles;
  const computed = yield* Ref.make<readonly string[]>([]);
  const listed = pipe(
    Rec.keys(COUNTED_FILES),
    Arr.map((name) => ({ name, file: files.join(root, name) })),
  );
  const check = { root, name: "counted", salt: [], codec: LengthsJson };
  const lengths = yield* cachedScanText(check)(listed, (entry, source) =>
    Ref.update(computed, Arr.append(entry.name)).pipe(Effect.as([source.length])),
  );
  const names = yield* Ref.get(computed);
  return { lengths, computed: Arr.sortBy(Str.Order)(names) };
});

const editedRuns = Effect.fn(function* editedRuns(): Effect.fn.Return<
  readonly CountedRun[],
  never,
  FixtureFiles | RepositoryFiles | Scope.Scope
> {
  const root = yield* gitRepositoryWith({ ...INSTALLED_FILES, ...COUNTED_FILES });
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* Effect.sleep(SETTLE_TIME);
  const first = yield* countedRun(root);
  yield* fixtures.writeFile(files.join(root, EDITED_NAME), EDITED_TEXT);
  yield* Effect.sleep(SETTLE_TIME);
  const second = yield* countedRun(root);
  return [first, second];
});

layer(fixtureLayer, { excludeTestServices: true })("cachedScanText", (it) => {
  it.effect("computes only the edited file again", () =>
    Effect.gen(function* edited() {
      const runs = yield* editedRuns();

      expect(runs).toStrictEqual([
        {
          lengths: [COUNTED_FILES["a.txt"].length, COUNTED_FILES["b.txt"].length],
          computed: Rec.keys(COUNTED_FILES),
        },
        { lengths: [COUNTED_FILES["a.txt"].length, EDITED_TEXT.length], computed: [EDITED_NAME] },
      ]);
    }),
  );
});
