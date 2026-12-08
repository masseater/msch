import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { nodeRepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { Effect, Layer, ManagedRuntime } from "effect";

/**
 * Long-lived runtime that reads repository files from the local disk, shared by every workflow
 * rule.
 * @hime5 msch.repository-services.runtime
 */
const runtime = nodeRepositoryFiles.pipe(Layer.provide(nodeServicesLayer), ManagedRuntime.make);

/**
 * Runs an effect that reads repository files, so synchronous lint rules can check the files a
 * workflow names.
 * @internal
 */
export const inRepository = <Found>(
  effect: Effect.Effect<Found, never, RepositoryFiles>,
): Effect.Effect<Found> => Effect.promise(() => runtime.runPromise(effect));
