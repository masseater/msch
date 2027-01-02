import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { alchemyRuntimeClasses } from "./alchemy-runtime-classes.ts";

/** @hime5 msch.test.alchemy-runtime-classes.default-worker */
const DEFAULT_WORKER = `import { Worker } from "@alchemy.run/cloudflare";

export default class CacheWorker extends Worker<CacheWorker>()("Cache", { main: import.meta.url }, make) {}
`;

/** @hime5 msch.test.alchemy-runtime-classes.durable-object */
const DURABLE_OBJECT = `import { DurableObject as Durable } from "@alchemy.run/cloudflare";

export class Player extends Durable<Player>()("Player", make) {}
`;

/** @hime5 msch.test.alchemy-runtime-classes.namespace-worker */
const NAMESPACE_WORKER = `import * as Cloudflare from "@alchemy.run/cloudflare";

export default class Edge extends Cloudflare.Worker<Edge>()("Edge", { main: import.meta.url }, make) {}
`;

/** @hime5 msch.test.alchemy-runtime-classes.resources */
const RESOURCES = `import { D1, Worker } from "@alchemy.run/cloudflare";

export const database = D1.Database("Db", {});

export const unused = Worker;
`;

/** @hime5 msch.test.alchemy-runtime-classes.foreign-class */
const FOREIGN_CLASS = `import { D1 } from "@alchemy.run/cloudflare";
import { Worker } from "./worker.ts";

export class Cache extends Worker<Cache>()("Cache", make) {}

export const database = D1.Database("Db", {});
`;

/** @hime5 msch.test.alchemy-runtime-classes.test-file */
const TEST_FILE = `import { Worker } from "@alchemy.run/cloudflare";

class Fake extends Worker<Fake>()("Fake", make) {}
`;

/** @hime5 msch.test.alchemy-runtime-classes.finds-classes */
const findsRuntimeClasses = Effect.gen(function* findsRuntimeClasses() {
  const root = yield* gitRepositoryWith({
    "apps/cache/src/cache.worker.ts": DEFAULT_WORKER,
    "apps/game/src/player.ts": DURABLE_OBJECT,
    "apps/edge/src/edge.ts": NAMESPACE_WORKER,
    "apps/cache/src/resources.ts": RESOURCES,
    "apps/cache/src/foreign.worker.ts": FOREIGN_CLASS,
    "apps/cache/src/fake.test.ts": TEST_FILE,
    "apps/cache/src/plain.ts": "export default class Plain {}\n",
  });

  const found = yield* alchemyRuntimeClasses(root);

  expect(Arr.sort(found, Str.Order)).toStrictEqual([
    "apps/cache/src/cache.worker.ts",
    "apps/edge/src/edge.ts",
    "apps/game/src/player.ts",
  ]);
});

layer(fixtureLayer)("alchemyRuntimeClasses", (it) => {
  it.effect(
    "finds files declaring a class that extends a call of a call of an @alchemy.run/cloudflare import, by what they import and not by their name, and ignores files that only use resources",
    () => findsRuntimeClasses,
  );
});
