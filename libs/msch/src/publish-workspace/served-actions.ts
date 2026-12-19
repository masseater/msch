import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { parseDocument } from "yaml";

import { SELF_NAME } from "#/config/index.ts";

import type { Edit } from "./crate-versions.ts";
import { tagCommit } from "./history.ts";
import { withField } from "./json-field.ts";
import { tagOf } from "./manifest.ts";
import type { Followed, Raise } from "./release-changes.ts";

/** @hime5 msch.served-actions.root */
const ROOT = ".";

/** @hime5 msch.served-actions.actions-directory */
const SHARED_ACTIONS = ".github/shared-actions";

/** @hime5 msch.served-actions.workflows-directory */
const WORKFLOWS = ".github/workflows";

/** @hime5 msch.served-actions.reusable-trigger */
const REUSABLE = ["on", "workflow_call"] as const;

/** @hime5 msch.served-actions.pin-file */
const PIN_FILE = "shared-actions.json";

/** @hime5 msch.served-actions.ref-key */
const REF_KEY = "ref";

/**
 * @hime5 msch.served-actions.pin-range
 * @internal
 */
export interface PinRange {
  readonly directory: string;
  readonly since: string;
  readonly head: string;
}

/** @hime5 msch.served-actions.read-concurrency */
const READ_CONCURRENCY = 8;

const isReusable = (source: Option.Option<string>): boolean =>
  Option.exists(source, (text) => parseDocument(text).hasIn(REUSABLE));

/** @internal */
export const servedPaths = Effect.fn("publish.servedPaths")(function* servedPaths(
  root: string = ROOT,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.readDirectory(files.join(root, WORKFLOWS));
  const workflows = pipe(
    names,
    Arr.map((name) => `${WORKFLOWS}/${name}`),
  );
  const sources = yield* Effect.forEach(
    workflows,
    (name) => files.readFile(files.join(root, name)),
    { concurrency: READ_CONCURRENCY },
  );
  const reusable = pipe(
    Arr.zip(workflows, sources),
    Arr.filter(([, source]) => isReusable(source)),
    Arr.map(([name]) => name),
  );
  return [SHARED_ACTIONS, ...reusable];
});

/** @internal */
export const followedPaths = Effect.fn("publish.followedPaths")(function* followedPaths(
  root: string = ROOT,
) {
  const paths = yield* servedPaths(root);
  const followed: Followed = { name: SELF_NAME, paths };
  return followed;
});

const lastServedCommit = Effect.fn("publish.lastServedCommit")(function* lastServedCommit(
  range: PinRange,
  root: string,
) {
  const files = yield* RepositoryFiles;
  const served = yield* servedPaths(root);
  const last = yield* files.gitOutput(root, [
    "log",
    "-1",
    "--format=%H",
    `${range.since}..${range.head}`,
    "--",
    ...served,
  ]);
  return pipe(last, Option.map(Str.trim), Option.filter(Str.isNonEmpty));
});

const pinnedTo = (path: string, text: string, commit: string): Option.Option<Edit> => {
  const next = withField(text, REF_KEY, commit);
  return Option.liftPredicate({ path, text: next }, () => next !== text);
};

const releasedSelf = Effect.fn("publish.releasedSelf")(function* releasedSelf(
  raises: readonly Raise[],
) {
  const own = Arr.findFirst(raises, ({ name }) => name === SELF_NAME);
  if (Option.isNone(own)) {
    return Option.none();
  }
  const { directory, name, from } = own.value;
  const since = yield* tagCommit(tagOf({ directory, name, version: from }));
  return since.pipe(Option.map((commit) => ({ directory, since: commit })));
});

/** @internal */
export const pinEditAt = Effect.fn("publish.pinEditAt")(function* pinEditAt(
  range: PinRange,
  root: string = ROOT,
) {
  const last = yield* lastServedCommit(range, root);
  if (Option.isNone(last)) {
    return Option.none<Edit>();
  }
  const files = yield* RepositoryFiles;
  const path = `${range.directory}/${PIN_FILE}`;
  const text = yield* files.readFile(files.join(root, path));
  return text.pipe(Option.flatMap((found) => pinnedTo(path, found, last.value)));
});

/** @internal */
export const pinEdits = Effect.fn("publish.pinEdits")(function* pinEdits(
  raises: readonly Raise[],
  head: string,
) {
  const self = yield* releasedSelf(raises);
  if (Option.isNone(self)) {
    return [];
  }
  const edit = yield* pinEditAt({ ...self.value, head });
  return Option.toArray(edit);
});
