import { outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Config, Effect, Option, String as Str, pipe } from "effect";

import type { Edit } from "./crate-versions.ts";
import { crateEdits } from "./crate-versions.ts";
import type { Raise } from "./release-changes.ts";
import { raisesAt } from "./release-changes.ts";

/** @hime5 msch.propose.release-branch Branch that carries the release pull request, reused and force-moved on every run. */
const RELEASE_BRANCH = "msch/release";

/** @hime5 msch.propose.title Title of the release pull request and first line of its commit message, with Japanese in the subject because commitlint requires it. */
const TITLE = "chore(release): 公開する版を上げる";

/** @hime5 msch.propose.file-mode Git file mode of a regular, non-executable file for the entries of the release tree. */
const FILE_MODE = "100644";

/** @hime5 msch.propose.owner-end Separates the owner from the repository name in owner/name, so the head filter of the pull request search can name the owner. */
const OWNER_END = "/";

/** @hime5 msch.propose.introduction Opening of the release pull request body that says what merging it publishes and how each raise was chosen. */
const INTRODUCTION =
  "Merging this publishes each workspace whose shipped files changed since its last release, raised by the largest Conventional Commit change among those commits:";

interface Target {
  readonly repository: string;
  readonly base: string;
  readonly head: string;
}

/** @internal */
export const describeRaises = (raises: readonly Raise[]): string =>
  pipe(
    raises,
    Arr.map(({ name, from, to }) => `- ${name}: ${from} → ${to}`),
    Arr.join("\n"),
  );

const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

const gh = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "gh", args: ["api", ...args] });

const treeFields = (edits: readonly Edit[]): readonly string[] =>
  pipe(
    edits,
    Arr.flatMap(({ path, text }) => [
      "-f",
      `tree[][path]=${path}`,
      "-f",
      `tree[][mode]=${FILE_MODE}`,
      "-f",
      "tree[][type]=blob",
      "-f",
      `tree[][content]=${text}`,
    ]),
  );

const ownerOf = (repository: string): string =>
  pipe(
    Str.split(repository, OWNER_END),
    Arr.head,
    Option.getOrElse(() => repository),
  );

const openPull = Effect.fn("publish.openPull")(function* openPull(repository: string) {
  const query = `state=open&head=${ownerOf(repository)}:${RELEASE_BRANCH}`;
  const number = yield* gh([`repos/${repository}/pulls?${query}`, "--jq", ".[0].number // empty"]);
  return Option.liftPredicate(number, Str.isNonEmpty);
});

const branchState = Effect.fn("publish.branchState")(function* branchState(repository: string) {
  return yield* gh([
    `repos/${repository}/commits/${RELEASE_BRANCH}`,
    "--jq",
    '[.commit.tree.sha, .parents[0].sha] | join(" ")',
  ]).pipe(
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );
});

const moveBranch = Effect.fn("publish.moveBranch")(function* moveBranch(
  repository: string,
  commit: string,
) {
  const ref = `repos/${repository}/git/refs`;
  const moved = yield* succeeds({
    command: "gh",
    args: [
      "api",
      "-X",
      "PATCH",
      `${ref}/heads/${RELEASE_BRANCH}`,
      "-f",
      `sha=${commit}`,
      "-F",
      "force=true",
    ],
  });
  if (!moved) {
    yield* gh(["-X", "POST", ref, "-f", `ref=refs/heads/${RELEASE_BRANCH}`, "-f", `sha=${commit}`]);
  }
});

const offerPull = Effect.fn("publish.offerPull")(function* offerPull(
  target: Target,
  listed: string,
) {
  const { repository, base } = target;
  const body = `${INTRODUCTION}\n\n${listed}`;
  const open = yield* openPull(repository);
  if (Option.isSome(open)) {
    yield* gh([
      "-X",
      "PATCH",
      `repos/${repository}/pulls/${open.value}`,
      "-f",
      `title=${TITLE}`,
      "-f",
      `body=${body}`,
    ]);
    return;
  }
  const url = yield* gh([
    "-X",
    "POST",
    `repos/${repository}/pulls`,
    "-f",
    `title=${TITLE}`,
    "-f",
    `head=${RELEASE_BRANCH}`,
    "-f",
    `base=${base}`,
    "-f",
    `body=${body}`,
    "--jq",
    ".html_url",
  ]);
  yield* Effect.logInfo(`opened the release pull request ${url}`);
});

const withdraw = Effect.fn("publish.withdraw")(function* withdraw(repository: string) {
  const open = yield* openPull(repository);
  if (Option.isNone(open)) {
    return;
  }
  yield* gh(["-X", "PATCH", `repos/${repository}/pulls/${open.value}`, "-f", "state=closed"]);
  yield* Effect.logInfo("closed the release pull request: no workspace waits for a new version");
});

const treeOf = Effect.fn("publish.treeOf")(function* treeOf(
  target: Target,
  edits: readonly Edit[],
) {
  const baseTree = yield* git(["rev-parse", `${target.head}^{tree}`]);
  return yield* gh([
    "-X",
    "POST",
    `repos/${target.repository}/git/trees`,
    "-f",
    `base_tree=${baseTree}`,
    ...treeFields(edits),
    "--jq",
    ".sha",
  ]);
});

const commitOf = Effect.fn("publish.commitOf")(function* commitOf(
  target: Target,
  tree: string,
  listed: string,
) {
  return yield* gh([
    "-X",
    "POST",
    `repos/${target.repository}/git/commits`,
    "-f",
    `message=${TITLE}\n\n${listed}`,
    "-f",
    `tree=${tree}`,
    "-f",
    `parents[]=${target.head}`,
    "--jq",
    ".sha",
  ]);
});

const propose = Effect.fn("publish.propose")(function* propose(
  target: Target,
  raises: readonly Raise[],
) {
  const listed = describeRaises(raises);
  const crates = yield* crateEdits(raises);
  const edits = [
    ...pipe(
      raises,
      Arr.map(({ manifest }) => manifest),
    ),
    ...crates,
  ];
  const tree = yield* treeOf(target, edits);
  const current = yield* branchState(target.repository);
  if (Option.exists(current, (state) => state === `${tree} ${target.head}`)) {
    return yield* Effect.logInfo(`the release pull request already raises:\n${listed}`);
  }
  const commit = yield* commitOf(target, tree, listed);
  yield* moveBranch(target.repository, commit);
  return yield* offerPull(target, listed);
});

/** @internal */
export const proposeRelease = Effect.fn("publish.proposeRelease")(function* proposeRelease(
  ref: string,
) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const head = yield* git(["rev-parse", `${ref}^{commit}`]);
  const raises = yield* raisesAt(head);
  if (Arr.isReadonlyArrayEmpty(raises)) {
    return yield* withdraw(repository);
  }
  return yield* propose({ repository, base: ref, head }, raises);
});
