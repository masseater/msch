import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { minimatch } from "minimatch";
import { isAbsolute, join, relative } from "pathe";
import type { Plugin } from "rolldown";
import type { PackUserConfig } from "vite-plus/pack";

import { isDeclaration } from "./declaration-hooks.ts";
import type { MarkedCode } from "./mark-initializers.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.pure-initializers.default-output-directory */
const DEFAULT_OUTPUT_DIRECTORY = "dist";

/** @hime5 msch.pure-initializers.relative-prefix */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.pure-initializers.parent-prefix */
const PARENT_PREFIX = "../";

const isFileList = Schema.is(Schema.Array(Schema.String));

const normalizePattern = (pattern: string): string => {
  const posix = toPosix(pattern);
  if (Str.startsWith(RELATIVE_PREFIX)(posix)) {
    return Str.slice(RELATIVE_PREFIX.length)(posix);
  }
  return posix;
};

const effectfulPatterns = ({ sideEffects }: PackageJson): Option.Option<readonly string[]> => {
  if (sideEffects === false) {
    return Option.some([]);
  }
  return pipe(Option.liftPredicate(sideEffects, isFileList), Option.map(Arr.map(normalizePattern)));
};

const nonEmptyDir = (raw: string): string => {
  if (Str.isEmpty(raw)) {
    return DEFAULT_OUTPUT_DIRECTORY;
  }
  return raw;
};

const resolvedOutDir = (directory: string, dir: string | undefined): string => {
  const chosen = nonEmptyDir(
    Option.fromUndefinedOr(dir).pipe(Option.getOrElse(() => DEFAULT_OUTPUT_DIRECTORY)),
  );
  if (isAbsolute(chosen)) {
    return chosen;
  }
  return join(directory, chosen);
};

const absolutePathOf = (directory: string, candidate: string): string => {
  if (isAbsolute(candidate)) {
    return candidate;
  }
  return join(directory, candidate);
};

const relativePathOf = (directory: string, candidate: string): Option.Option<string> => {
  const rel = toPosix(relative(directory, absolutePathOf(directory, candidate)));
  return Option.liftPredicate(
    rel,
    (path) => Str.isNonEmpty(path) && !Str.startsWith(PARENT_PREFIX)(path),
  );
};

const matchesAnyPattern = (relPath: string, patterns: readonly string[]): boolean =>
  pipe(
    patterns,
    Arr.some((pattern) =>
      minimatch(relPath, pattern, { dot: true, matchBase: !Str.includes("/")(pattern) }),
    ),
  );

const marked = Effect.fn(function* marked(file: string, code: string) {
  const { markInitializers } = yield* Effect.promise(() => import("./mark-initializers.ts"));
  return yield* markInitializers(file, code);
});

const markerBeside = (directory: string, effectful: readonly string[]): Plugin => ({
  name: "msch:pure-initializers",
  renderChunk: (code, { fileName, moduleIds }, { dir }): Promise<MarkedCode | undefined> => {
    const candidates = [join(resolvedOutDir(directory, dir), fileName), ...moduleIds];
    const hasEffect = pipe(
      candidates,
      Arr.map((file) => relativePathOf(directory, file)),
      Arr.getSomes,
      Arr.some((rel) => matchesAnyPattern(rel, effectful)),
    );
    const free = !hasEffect && !isDeclaration(fileName);
    return marked(fileName, code).pipe(
      Effect.when(Effect.succeed(free)),
      Effect.map(Option.getOrUndefined),
      Effect.runPromise,
    );
  },
});

export const withPureInitializers =
  (directory: string, manifest: PackageJson) =>
  (pack: PackUserConfig): PackUserConfig =>
    pipe(
      effectfulPatterns(manifest),
      Option.match({
        onNone: () => pack,
        onSome: (effectful) => ({
          ...pack,
          plugins: [markerBeside(directory, effectful), pack.plugins],
        }),
      }),
    );
