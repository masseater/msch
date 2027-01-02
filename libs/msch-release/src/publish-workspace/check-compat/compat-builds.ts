import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { compatMembers } from "./compat-workspace.ts";
import { buildsNativeForHost } from "./native-builds.ts";

/** @internal */
export const compatBuildsOf = Effect.fn(function* compatBuildsOf(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const absolute = files.join(root, directory);
  const manifest = yield* readVersionedPackageJson(absolute);
  const closure = yield* compatMembers(absolute, manifest);
  return pipe(
    closure,
    Arr.flatMap(({ manifest: member }): readonly string[] => {
      const build = `${member.name}#build`;
      if (buildsNativeForHost(member)) {
        return [build, `${member.name}#native`];
      }
      return [build];
    }),
  );
});
