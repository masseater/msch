import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Layer, ManagedRuntime } from "effect";

/** @hime5 msch.repository-services.runtime */
const runtime = nodeRepositoryFiles.pipe(Layer.provide(nodeServicesLayer), ManagedRuntime.make);

/** @internal */
export const inRepository = <Found>(
  effect: Effect.Effect<Found, never, RepositoryFiles>,
): Effect.Effect<Found> => Effect.promise(() => runtime.runPromise(effect));
