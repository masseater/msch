import { outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Config, Effect, Option, String as Str, pipe } from "effect";

import type { Edit } from "./crate-versions.ts";
import { crateEdits } from "./crate-versions.ts";
import type { Raise } from "./release-changes.ts";
import { raisesAt } from "./release-changes.ts";

/**
 * Branch that carries the release pull request, reused and force-moved on every run.
 * @hime5 msch.propose.release-branch
 */
const RELEASE_BRANCH = "msch/release";

/**
 * Title of the release pull request and first line of its commit message.
 * @hime5 msch.propose.title
 */
const TITLE = "chore(release): raise the versions to publish";

/**
 * Git file mode of a regular, non-executable file for the entries of the release tree.
 * @hime5 msch.propose.file-mode
 */
const FILE_MODE = "100644";

/**
 * Separates the owner from the repository name in owner/name, so the head filter of the pull
 * request search can name the owner.
 * @hime5 msch.propose.owner-end
 */
const OWNER_END = "/";

/**
 * Opening of the release pull request body that says what merging it publishes and how each raise
 * was chosen.
 * @hime5 msch.propose.introduction
 */
const INTRODUCTION =
  "Merging this publishes each workspace whose shipped files changed since its last release, raised by the largest Conventional Commit change among those commits:";

/** Repository, base branch and commit that the release pull request builds on. */
interface Target {
  readonly repository: string;
  readonly base: string;
  readonly head: string;
}

/**
 * Lists each workspace's old and new version as Markdown bullets for the release commit and pull
 * request body.
 * @internal
 */
export const describeRaises = (raises: readonly Raise[]): string =>
  pipe(
    raises,
    Arr.map(({ name, from, to }) => `- ${name}: ${from} → ${to}`),
    Arr.join("\n"),
  );

/** Runs a git command in the repository and returns its output. */
const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

/** Calls the GitHub REST API through the gh CLI and returns its output. */
const gh = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "gh", args: ["api", ...args] });

/**
 * Turns file rewrites into the form fields of a GitHub create-tree request, each as a regular file
 * blob.
 */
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

/** Takes the owner from an owner/name repository slug. */
const ownerOf = (repository: string): string =>
  pipe(
    Str.split(repository, OWNER_END),
    Arr.head,
    Option.getOrElse(() => repository),
  );

/** Finds the number of the open release pull request, if any. */
const openPull = Effect.fn("publish.openPull")(function* openPull(repository: string) {
  const query = `state=open&head=${ownerOf(repository)}:${RELEASE_BRANCH}`;
  const number = yield* gh([`repos/${repository}/pulls?${query}`, "--jq", ".[0].number // empty"]);
  return Option.liftPredicate(number, Str.isNonEmpty);
});

/**
 * Reads the tree and parent of the current release branch commit, so an unchanged proposal can be
 * left alone.
 */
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

/** Force-moves the release branch to a commit, creating the branch when it does not exist. */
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

/**
 * Updates the open release pull request with the current list of raises, or opens one when none is
 * open.
 */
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

/** Closes the open release pull request when no workspace has changes waiting to be published. */
const withdraw = Effect.fn("publish.withdraw")(function* withdraw(repository: string) {
  const open = yield* openPull(repository);
  if (Option.isNone(open)) {
    return;
  }
  yield* gh(["-X", "PATCH", `repos/${repository}/pulls/${open.value}`, "-f", "state=closed"]);
  yield* Effect.logInfo("closed the release pull request: no workspace waits for a new version");
});

/**
 * Creates a git tree on GitHub that applies the version rewrites on top of the head commit's tree.
 */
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

/**
 * Creates the release commit on GitHub, on top of the head commit, whose message lists the raises.
 */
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

/**
 * Commits the version rewrites to the release branch and opens or updates its pull request, doing
 * nothing when the branch already holds the same tree on the same head.
 */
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

/**
 * Entry of msch publish propose: computes the raises since each workspace's last release at the ref
 * and keeps one release pull request in step with them, closing it when nothing waits.
 * @internal
 */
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
