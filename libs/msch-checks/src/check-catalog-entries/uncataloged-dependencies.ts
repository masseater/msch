import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import type { specifiedIn } from "@r_masseater/msch-workspace/package";
import { manifestOffsetIn, manifestSpecifiers } from "@r_masseater/msch-workspace/package";
import { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { isPlugin, workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

type Specified = ReturnType<typeof specifiedIn>[number];
type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.uncataloged-dependencies.rule */
const RULE: RuleName = "uncataloged-dependency";

/** @hime5 msch.uncataloged-dependencies.owned-elsewhere */
const OWNED_ELSEWHERE: readonly string[] = [
  SPECIFIER_PROTOCOL.catalog,
  SPECIFIER_PROTOCOL.workspace,
  SPECIFIER_PROTOCOL.link,
  SPECIFIER_PROTOCOL.file,
];

/** @hime5 msch.uncataloged-dependencies.root-directory */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.uncataloged-dependencies.message */
const MESSAGE =
  "is a version written in this package.json. Add it to the catalog in pnpm-workspace.yaml and write `catalog:` here, so that one entry owns the version and every package that uses the dependency moves together.";

const isOwnedElsewhere = ({ specifier }: Specified): boolean =>
  pipe(
    OWNED_ELSEWHERE,
    Arr.some((protocol) => Str.startsWith(protocol)(specifier)),
  );

const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    manifestSpecifiers(source),
    Arr.filter((found) => !isOwnedElsewhere(found)),
    Arr.map((found): Problem => ({
      file: entry.file,
      ...positionOf(source)(manifestOffsetIn(source)(found)),
      rule: RULE,
      message: `\`${found.name}\` \`${found.specifier}\` ${MESSAGE}`,
    })),
  );

/** @internal */
export const uncatalogedDependencies = Effect.fn(function* uncatalogedDependencies(root: string) {
  const files = yield* RepositoryFiles;
  const projects = yield* workspaceProjects(root);
  const installed = yield* pipe(
    projects,
    Effect.filter(({ directory, published }) =>
      isPlugin(root, directory).pipe(Effect.map((found) => published || !found)),
    ),
    Effect.map(Arr.map(({ directory }) => directory)),
  );
  const listed = pipe(
    [ROOT_DIRECTORY, ...installed],
    Arr.map((directory): Listed => {
      const name = files.join(directory, PACKAGE_JSON_FILE);
      return { name, file: files.join(root, name) };
    }),
  );
  return yield* scanText(listed, problemsIn);
});
