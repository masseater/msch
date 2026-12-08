import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { nodeRepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { Effect, Layer, ManagedRuntime } from "effect";

/** @hime5 msch.repository-services.runtime Long-lived runtime that reads repository files from the local disk, shared by every workflow rule. */
const runtime = nodeRepositoryFiles.pipe(Layer.provide(nodeServicesLayer), ManagedRuntime.make);

/** @internal */
export const inRepository = <Found>(
  effect: Effect.Effect<Found, never, RepositoryFiles>,
): Effect.Effect<Found> => Effect.promise(() => runtime.runPromise(effect));
