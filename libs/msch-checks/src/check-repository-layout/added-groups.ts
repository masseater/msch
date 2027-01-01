import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, pipe } from "effect";

/** @hime5 msch.added-groups.root-config */
const RootConfig = Schema.Struct({
  msch: Schema.Struct({ workspaceGroups: Schema.Array(Schema.String) }),
});

const decodeRootConfig = Schema.decodeUnknownOption(RootConfig);

export const addedGroups = Effect.fn(function* addedGroups(root: string) {
  const files = yield* RepositoryFiles;
  const config = yield* viteConfigOf(files.join(root, VITE_CONFIG_FILE)).pipe(Effect.option);
  return pipe(
    config,
    Option.flatMap(decodeRootConfig),
    Option.match({ onNone: () => [], onSome: ({ msch }) => msch.workspaceGroups }),
  );
});
