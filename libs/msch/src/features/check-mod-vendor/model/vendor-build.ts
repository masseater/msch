import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { rolldown } from "rolldown";
import type { OutputAsset, OutputChunk } from "rolldown";

import { bundleErrorDetail } from "#/shared/lib/bundle-error.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { entrySource } from "./vendor-imports.ts";

const ENTRY_PREFIX = "\0msch-vendor:";
const NODE_MODULES = "node_modules";
const PACKAGE_FILE = "package.json";

export interface VendorRequest {
  readonly name: string;
  readonly names: readonly string[];
  readonly from: string;
  readonly root: string;
}

const ancestors = (
  from: string,
  root: string,
  dirname: (file: string) => string,
): readonly string[] =>
  Arr.unfold(
    Option.some(from),
    (current): Option.Option<readonly [string, Option.Option<string>]> =>
      pipe(
        current,
        Option.map((directory) => {
          const parent = dirname(directory);
          const next = pipe(
            parent,
            Option.liftPredicate(() => directory !== root && parent !== directory),
          );
          return [directory, next] as const;
        }),
      ),
  );

const packageDirectory = Effect.fn("packageDirectory")(function* packageDirectory(
  request: VendorRequest,
) {
  const files = yield* RepositoryFiles;
  const candidates = pipe(
    ancestors(request.from, request.root, files.dirname),
    Arr.map((directory) => files.join(directory, NODE_MODULES, request.name)),
  );
  const found = yield* Effect.findFirst(candidates, (candidate) =>
    files.exists(files.join(candidate, PACKAGE_FILE)),
  );
  return yield* Option.match(found, {
    onNone: () => Effect.fail(`${request.name} is not installed, so it cannot be bundled.`),
    onSome: files.realPath,
  });
});

const isChunk = (output: OutputAsset | OutputChunk): output is OutputChunk =>
  output.type === "chunk";

interface VirtualPlugin {
  readonly name: string;
  readonly resolveId: (id: string) => string | null;
  readonly load: (id: string) => string | null;
}

const vendorPlugin = (request: VendorRequest): VirtualPlugin => {
  const entry = `${ENTRY_PREFIX}${request.name}`;
  const isEntry = (id: string): boolean => id === entry;
  return {
    name: "msch-vendor",
    resolveId: (id) => pipe(id, Option.liftPredicate(isEntry), Option.getOrNull),
    load: (id) =>
      pipe(
        id,
        Option.liftPredicate(isEntry),
        Option.map(() => entrySource(request.name, request.names)),
        Option.getOrNull,
      ),
  };
};

/** @internal */
export const vendorFiles = Effect.fn("vendorFiles")(function* vendorFiles(request: VendorRequest) {
  const files = yield* RepositoryFiles;
  const directory = yield* packageDirectory(request);
  const built = yield* Effect.tryPromise({
    try: () =>
      rolldown({
        input: { [request.name]: `${ENTRY_PREFIX}${request.name}` },
        cwd: request.from,
        platform: "neutral",
        logLevel: "silent",
        plugins: [vendorPlugin(request)],
      }),
    catch: bundleErrorDetail,
  });
  const output = yield* Effect.tryPromise({
    try: () =>
      built.generate({
        format: "esm",
        preserveModules: true,
        preserveModulesRoot: files.dirname(directory),
        entryFileNames: "[name].js",
      }),
    catch: bundleErrorDetail,
  }).pipe(Effect.ensuring(Effect.promise(() => built.close())));
  return pipe(
    output.output,
    Arr.filter(isChunk),
    Arr.map((chunk) => [chunk.fileName, chunk.code] as const),
    Rec.fromEntries,
    Rec.set(`${request.name}.d.ts`, `export * from "${request.name}";\n`),
  );
});
