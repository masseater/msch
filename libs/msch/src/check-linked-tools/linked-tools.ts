import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { dependencies, unlinkedTools } from "@r_masseater/vpa-dependencies";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { viteConfigOf } from "#/vite-config.ts";

/** @hime5 msch.linked-tools.rule */
const RULE = "unlinked-tool";

/** @hime5 msch.linked-tools.config-file */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.linked-tools.bin-directory */
const BIN_DIRECTORY = "node_modules/.bin";

/** @hime5 msch.linked-tools.message */
const MESSAGE =
  "This tool from `dependencies` in vite.config.ts is not linked, so a task that runs it gets another copy from PATH or none. A package manager command that skips the prepare script, such as an update, removes these links. Run `vp exec msch --prepare` to link them again.";

/** @hime5 msch.linked-tools.tools-config */
const ToolsConfig = Schema.Struct({ dependencies: dependencies().settings });

const decodeTools = Schema.decodeUnknownOption(ToolsConfig);

/** @internal */
export const checkLinkedTools = Effect.fn(function* checkLinkedTools(root: string) {
  const files = yield* RepositoryFiles;
  const config = yield* viteConfigOf(files.join(root, CONFIG_FILE)).pipe(Effect.option);
  const missing = yield* pipe(
    config,
    Option.flatMap(decodeTools),
    Option.match({
      onNone: () => Effect.succeed<readonly string[]>([]),
      onSome: ({ dependencies: tools }) => unlinkedTools(root, tools),
    }),
  );
  return pipe(
    missing,
    Arr.map((name) => problemInFile(RULE)(files.join(root, BIN_DIRECTORY, name), MESSAGE)),
  );
});
