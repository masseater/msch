import { readVersionedPackageJson } from "@r_masseater/kestrion/npm";
import { Array as Arr, Console, Effect, Path, Record as Rec, Semaphore, pipe } from "effect";

import { installedConsumer } from "./compat-consumer.ts";
import type { InstalledConsumer } from "./compat-consumer.ts";
import { IncompatiblePackage, compatCasesOf, smokeTargetsOf } from "./compat-manifest.ts";
import type { CompatCase } from "./compat-manifest.ts";
import { checkPluginInstall } from "./compat-plugin.ts";
import { BIN_ARGUMENTS, CRASH, importsCleanly, loadsCleanly } from "./compat-start.ts";
import {
  packedManifestOf,
  standaloneTarballsFor,
  tarballsFor,
  workspaceTarballs,
} from "./compat-workspace.ts";
import type { LocalPackage, Tarballs } from "./compat-workspace.ts";
import type { VersionedPackageJson } from "./manifest.ts";

/** @hime5 msch.compat.single */
const SINGLE = 1;

/** @hime5 msch.compat.smoke */
interface Smoke {
  readonly manifest: VersionedPackageJson;
  readonly compat: CompatCase;
  readonly installed: InstalledConsumer;
}

const importsOf = (manifest: VersionedPackageJson, compat: CompatCase): readonly string[] => {
  if (compat.label === "npx") {
    return [];
  }
  return smokeTargetsOf(manifest).imports;
};

const smoke = Effect.fn(function* smoke({ manifest, compat, installed }: Smoke) {
  const path = yield* Path.Path;
  const { directory: consumer, runtime } = installed;
  const runs = pipe(
    smokeTargetsOf(manifest).bins,
    Arr.flatMap((file) =>
      pipe(
        BIN_ARGUMENTS,
        Arr.map((args) => [path.join(consumer, "node_modules", manifest.name, file), ...args]),
      ),
    ),
  );
  const specifiers = importsOf(manifest, compat);
  yield* importsCleanly({ runtime, consumer, specifiers });
  yield* Effect.forEach(runs, (args) => loadsCleanly({ runtime, consumer, failure: CRASH, args }), {
    concurrency: 1,
    discard: true,
  });
});

/** @hime5 msch.compat.run */
interface Run {
  readonly manifest: VersionedPackageJson;
  readonly local: readonly LocalPackage[];
  readonly compat: CompatCase;
}

const tarballsForCase = ({ manifest, local, compat }: Run): Tarballs => {
  if (compat.label === "npx") {
    return standaloneTarballsFor(manifest.peerDependencies ?? {})(local);
  }
  return tarballsFor(compat.peers)(local);
};

const runCase = Effect.fn(function* runCase(checked: Run) {
  const { manifest, compat } = checked;
  const installed = yield* installedConsumer(".", {
    ...compat,
    name: manifest.name,
    tarballs: tarballsForCase(checked),
  });
  const peers = pipe(
    Rec.toEntries(compat.peers),
    Arr.map(([name, range]) => `${name}@${range}`),
    Arr.join(", "),
  );
  yield* Console.log(
    `${manifest.name} ${compat.label}: Node.js ${installed.version}, peers ${peers}`,
  );
  yield* smoke({ manifest, compat, installed });
}, Effect.scoped);

/** @internal */
export const checkCompatPacking = Effect.fn(function* checkCompatPacking(
  directory: string,
  packing: Semaphore.Semaphore,
  alreadyBuilt: boolean,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (Arr.isReadonlyArrayEmpty(compatCasesOf(manifest))) {
    return yield* IncompatiblePackage.make({
      message: `${manifest.name} declares no engines.node, so there is no supported Node.js range to check`,
    });
  }
  const local = yield* workspaceTarballs(directory, manifest, alreadyBuilt).pipe(
    Semaphore.withPermits(packing, SINGLE),
  );
  const packed = yield* packedManifestOf(local, manifest);
  const cases = compatCasesOf(packed);
  yield* Effect.forEach(cases, (compat) => runCase({ manifest, local, compat }), {
    concurrency: "unbounded",
    discard: true,
  });
  return yield* checkPluginInstall(directory, manifest, tarballsFor({})(local));
}, Effect.scoped);

/** @internal */
export const checkCompat = Effect.fn(function* checkCompat(
  directory: string,
  alreadyBuilt: boolean,
) {
  const packing = yield* Semaphore.make(SINGLE);
  return yield* checkCompatPacking(directory, packing, alreadyBuilt);
});
