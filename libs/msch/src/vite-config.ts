import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";
import type { resolveConfigFromFile } from "vite-plus";

type ViteConfig = Awaited<ReturnType<typeof resolveConfigFromFile>>;

/** @hime5 msch.vite-config.loaded */
const loaded = new Map<string, Promise<ViteConfig>>();

const taggedError = Schema.TaggedError;

/** @internal */
export class ViteConfigUnreadable extends taggedError<
  ViteConfigUnreadable,
  { readonly brand: unique symbol }
>()("ViteConfigUnreadable", { file: Schema.String, reason: Schema.String }) {}

/** @internal */
export const viteConfigOf = Effect.fn(function* viteConfigOf(file: string) {
  const unreadable = (error: unknown): ViteConfigUnreadable =>
    ViteConfigUnreadable.make({ file, reason: String(error) });
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const key = `${file}\0${Option.getOrElse(text, () => "")}`;
  const { resolveConfigFromFile: resolve } = yield* Effect.tryPromise({
    try: () => import("vite-plus"),
    catch: unreadable,
  });
  return yield* Effect.tryPromise({
    try: () => loaded.getOrInsertComputed(key, () => resolve(file)),
    catch: unreadable,
  });
});
