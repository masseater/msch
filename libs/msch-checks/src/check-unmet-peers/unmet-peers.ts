import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { lockedPeerIssues } from "#/peer-issues/index.ts";
import type { PeerIssues } from "#/peer-issues/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type ProjectIssues = PeerIssues[string];

/** @hime5 msch.unmet-peers.rule */
const RULE: RuleName = "unmet-peer";

/** @hime5 msch.unmet-peers.start */
const START = 0;

/** @hime5 msch.unmet-peers.unmet */
interface Unmet {
  readonly peer: string;
  readonly wanted: string;
  readonly held: string;
  readonly direct: string;
  readonly requirer: string;
  readonly requirerVersion: string;
}

/** @hime5 msch.unmet-peers.issue */
interface Issue {
  readonly parents: ProjectIssues["missing"][string][number]["parents"];
  readonly optional: boolean;
  readonly wantedRange: string;
}

const unmetOf =
  (peer: string, held: string) =>
  ({ parents, wantedRange }: Issue): readonly Unmet[] =>
    pipe(
      Option.all([Arr.head(parents), Arr.last(parents)]),
      Option.map(([direct, requirer]): Unmet => ({
        peer,
        held,
        wanted: wantedRange,
        direct: direct.name,
        requirer: requirer.name,
        requirerVersion: requirer.version,
      })),
      Option.toArray,
    );

const isOwn = (name: string): boolean =>
  Option.exists(scopeOfName(name), (scope) => Option.contains(scopeOfName(SELF_NAME), scope));

const isRequired = ({ optional }: Issue): boolean => !optional;

const unmetIn = ({ bad, missing }: ProjectIssues): readonly Unmet[] => [
  ...pipe(
    Rec.toEntries(bad),
    Arr.flatMap(([peer, issues]) =>
      pipe(
        issues,
        Arr.filter(isRequired),
        Arr.flatMap((issue) => unmetOf(peer, `holds ${peer}@${issue.foundVersion}`)(issue)),
      ),
    ),
  ),
  ...pipe(
    Rec.toEntries(missing),
    Arr.flatMap(([peer, issues]) =>
      pipe(issues, Arr.filter(isRequired), Arr.flatMap(unmetOf(peer, `has no ${peer}`))),
    ),
  ),
];

const messageFor = ({ peer, wanted, held, requirer, requirerVersion }: Unmet): string =>
  `${requirer}@${requirerVersion} needs ${peer}@${wanted}, while pnpm-lock.yaml ${held}. pnpm only warns about it, and ${requirer} breaks when it calls what that version changed. Use a version in the range, remove the pin of ${peer} if this repository does not import it, or raise ${requirer} to a release that accepts the version.`;

const indexOf = (source: string, { peer, direct }: Unmet): number =>
  pipe(
    [peer, direct],
    Arr.map((name) => Str.indexOf(`"${name}"`)(source)),
    Arr.getSomes,
    Arr.head,
    Option.getOrElse(() => START),
  );

const problemsAt = Effect.fn(function* problemsAt(
  root: string,
  [importer, project]: readonly [string, ProjectIssues],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, importer, PACKAGE_JSON_FILE);
  const source = yield* files.readFile(file);
  const text = Option.getOrElse(source, () => "");
  return pipe(
    unmetIn(project),
    Arr.filter(({ peer, requirer }) => isOwn(requirer) && !isOwn(peer)),
    Arr.dedupeWith((left, right) => messageFor(left) === messageFor(right)),
    Arr.map((unmet): Problem =>
      problemAtIndex(RULE)(file, text)(indexOf(text, unmet), messageFor(unmet)),
    ),
  );
});

/** @internal */
export const checkUnmetPeers = Effect.fn(function* checkUnmetPeers(root: string) {
  const files = yield* RepositoryFiles;
  const members = yield* workspaceDirectories(root);
  const directories = pipe(
    [root, ...members],
    Arr.map((directory) => files.resolve(root, directory)),
    Arr.dedupe,
  );
  const issues = yield* lockedPeerIssues(root, directories);
  const found = yield* Effect.forEach(Rec.toEntries(issues), (entry) => problemsAt(root, entry), {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});
