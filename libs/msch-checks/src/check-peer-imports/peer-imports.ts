import { requiredStack, stackReplacements } from "@r_masseater/msch-vocabulary";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import {
  bannedDependencies,
  listDependencies,
  ownPeers,
  withOwnPeers,
  withRemotionVideos,
  workspaceOf,
} from "#/check-dependencies/index.ts";

import { importsOf } from "./written-imports.ts";
import type { WrittenImport } from "./written-imports.ts";

type Dependency = Parameters<typeof workspaceOf>[0];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.peer-imports.rule */
const RULE: RuleName = "own-peer-import";

const bannedPeers = Effect.fn(function* bannedPeers(root: string) {
  const dependencies = yield* listDependencies(root);
  const peers = yield* ownPeers(root);
  const rules = withRemotionVideos({ banned: requiredStack }, dependencies);
  const beyondPeers = bannedDependencies(withOwnPeers(rules, dependencies, peers), dependencies);
  return pipe(
    bannedDependencies(rules, dependencies),
    Arr.filter((dependency) => !beyondPeers.includes(dependency)),
  );
});

const fixFor = (name: string): string =>
  pipe(
    Rec.get(stackReplacements, name),
    Option.match({
      onNone: () => "Use what that package exports, or add what is missing to that package.",
      onSome: (replacement) => `Import ${replacement} instead.`,
    }),
  );

const problemsOf =
  (dependency: Dependency) =>
  (imports: readonly WrittenImport[]): readonly Problem[] =>
    pipe(
      imports,
      Arr.map(({ file, source, start }) =>
        problemAtIndex(RULE)(file, source)(
          start,
          `${dependency.name} is banned by the stack, and ${dependency.manifest} may list it only because one of our own packages asks for it as a peer. Importing it here builds on it directly. ${fixFor(dependency.name)}`,
        ),
      ),
    );

/** @internal */
export const checkPeerImports = Effect.fn(function* checkPeerImports(root: string) {
  const directories = yield* workspaceDirectories(root);
  const dependencies = yield* bannedPeers(root);
  const found = yield* Effect.forEach(
    dependencies,
    (dependency) =>
      importsOf({ root, directories, directory: workspaceOf(dependency) }, dependency.name).pipe(
        Effect.map(problemsOf(dependency)),
      ),
    { concurrency: 1 },
  );
  return Arr.flatten(found);
});
