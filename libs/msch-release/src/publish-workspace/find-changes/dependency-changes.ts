import { Effect } from "effect";

import type { Package } from "#/publish-workspace/release-package.ts";

import { bundledSources } from "./bundled-packages.ts";
import type { BundledPackages } from "./bundled-packages.ts";
import { catalogMessages } from "./change-log.ts";
import { compiledCrates } from "./compiled-crates.ts";
import { lockHistory } from "./locked-bundles.ts";

/** @internal */
export const dependencyChanges = Effect.fn(function* dependencyChanges(bundled: BundledPackages) {
  const lockMessages = yield* lockHistory();
  return Effect.fn(function* changesOf(pack: Package, since: string, head: string) {
    const crates = yield* compiledCrates(pack, since, head);
    const ranges = yield* catalogMessages(pack.text, since, head);
    const taken = { sources: bundledSources(bundled, pack), installs: pack.installs };
    const locked = yield* lockMessages(taken, since, head);
    return { paths: crates.paths, messages: [...ranges, ...locked, ...crates.messages] };
  });
});
