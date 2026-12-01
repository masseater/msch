import { Effect, Layer, ManagedRuntime } from "effect";

import type { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { nodeRepositoryFiles, nodeServicesLayer } from "#/shared/lib/repository-files.ts";

const runtime = ManagedRuntime.make(Layer.provide(nodeRepositoryFiles, nodeServicesLayer));

/** @internal */
export const inRepository = <Found>(
  effect: Effect.Effect<Found, never, RepositoryFiles>,
): Effect.Effect<Found> => Effect.promise(() => runtime.runPromise(effect));
