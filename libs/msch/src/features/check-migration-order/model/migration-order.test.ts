import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, Layer, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkMigrationOrder } from "./migration-order.ts";

/** @hime5 msch.test.migration-order.base-config Configuration that points the check at HEAD as the base the branch is compared with. */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

const migration = (directory: string, folder: string): Record<string, string> => ({
  [`${directory}/${folder}/snapshot.json`]: `{ "id": "${folder}" }\n`,
  [`${directory}/${folder}/migration.sql`]: "SELECT 1;\n",
});

/** @hime5 msch.test.migration-order.merged-first Migration directory whose base already applied a later migration than the new ones. */
const MERGED_FIRST = "apps/merged-first/drizzle";

/** @hime5 msch.test.migration-order.stale Migration directory whose newest base migration is removed in the working tree. */
const STALE = "apps/stale/drizzle";

/** @hime5 msch.test.migration-order.fresh Migration directory that exists only on the branch, so nothing applied can precede it. */
const FRESH = "apps/fresh/drizzle";

/** @hime5 msch.test.migration-order.reports-new-migrations-before-applied-ones Checks that a new migration sorting before one the base already has is reported, and a new directory is not. */
const reportsNewMigrationsBeforeAppliedOnes = Effect.gen(
  function* reportsNewMigrationsBeforeAppliedOnes() {
    const root = yield* changedRepositoryWith(
      {
        ...migration(MERGED_FIRST, "20261001000000_first"),
        ...migration(MERGED_FIRST, "20261003000000_applied"),
        ...migration(STALE, "20261001000000_first"),
        ...migration(STALE, "20261003000000_on_base"),
      },
      {
        ...migration(MERGED_FIRST, "20261002000000_late"),
        ...migration(MERGED_FIRST, "20261004000000_after"),
        ...migration(STALE, "20261002000000_late"),
        ...migration(FRESH, "20261001000000_first"),
      },
    );
    const files = yield* RepositoryFiles;
    yield* files.removeFile(files.join(root, STALE, "20261003000000_on_base", "snapshot.json"));
    yield* files.removeFile(files.join(root, STALE, "20261003000000_on_base", "migration.sql"));
    const problems = yield* checkMigrationOrder(root).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    );

    expect(
      pipe(
        problems,
        Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
        (reported) => Arr.sort(reported, Str.Order),
      ),
    ).toStrictEqual([
      `migration-order ${MERGED_FIRST}/20261002000000_late/snapshot.json`,
      `migration-order ${STALE}/20261002000000_late/snapshot.json`,
    ]);
  },
);

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("migration order", (it) => {
  it.effect(
    "reports a new migration that sorts before one the base already has",
    () => reportsNewMigrationsBeforeAppliedOnes,
  );
});
