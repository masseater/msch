import { run } from "@r_masseater/node-repo/process";
import { withoutPrefix } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schedule,
  Schema,
  pipe,
} from "effect";

import { isRelease } from "./bump.ts";
import { repositoryOf } from "./existence.ts";
import type { VersionedPackageJson } from "./manifest.ts";
import { goesToNpm, tagOf } from "./manifest.ts";
import { claimsRepository, publishedManifests } from "./npm-lookup.ts";
import { builtCommit, provenanceCommit } from "./provenance.ts";
import { checkedOutCommit } from "./verified.ts";

/** @hime5 msch.tags.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

/** @hime5 msch.tags.ref-prefix */
const REF_PREFIX = "refs/tags/";

/** @hime5 msch.tags.commit-type */
const COMMIT = "commit";

/** @hime5 msch.tags.first-retry */
const FIRST_RETRY = "10 seconds";

/** @hime5 msch.tags.retries */
const RETRIES = 3;

/** @hime5 msch.tags.target */
const Target = Schema.Struct({ type: Schema.String, sha: Schema.String });

/** @hime5 msch.tags.tag-ref */
const TagRef = Schema.Struct({ ref: Schema.String, object: Target });

/** @hime5 msch.tags.tag-refs */
const TagRefs = TagRef.pipe(Schema.Array, Schema.fromJsonString);

/** @internal */
export type Tags = ReadonlyMap<string, typeof Target.Type>;

/**
 * @hime5 msch.tags.workspace
 * @internal
 */
export interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/**
 * @hime5 msch.tags.revision
 * @internal
 */
export interface Revision {
  readonly tag: string;
  readonly sha: string;
}

const withoutRefPrefix = withoutPrefix(REF_PREFIX);

/** @internal */
export const repositoryTags = Effect.fn(function* repositoryTags() {
  const repository = yield* repositoryOf;
  const printed = yield* run("gh", ["api", `repos/${repository}/git/matching-refs/tags`]);
  const refs = yield* Schema.decodeEffect(TagRefs)(printed);
  const tags: Tags = new Map(
    pipe(
      refs,
      Arr.map(({ ref, object }) => [withoutRefPrefix(ref), object] as const),
    ),
  );
  return tags;
});

/** @internal */
export const tagCommit = Effect.fn(function* tagCommit(tags: Tags, tag: string) {
  const target = tags.get(tag);
  if (Predicate.isUndefined(target)) {
    return Option.none<string>();
  }
  if (target.type === COMMIT) {
    return Option.some(target.sha);
  }
  const repository = yield* repositoryOf;
  const endpoint = `repos/${repository}/commits/${REF_PREFIX}${tag}`;
  return yield* run("gh", ["api", endpoint, "--jq", ".sha"]).pipe(Effect.asSome);
});

/** @hime5 msch.tags.token-env */
const tokenEnv = Config.option(Config.String("GITHUB_APP_TOKEN")).pipe(
  Effect.map(
    Option.match({
      onNone: (): Readonly<Record<string, string>> => ({}),
      onSome: (value): Readonly<Record<string, string>> => ({ GH_TOKEN: value }),
    }),
  ),
);

/** @internal */
export const createTag = Effect.fn(function* createTag({ tag, sha }: Revision) {
  const repository = yield* repositoryOf;
  const env = yield* tokenEnv;
  yield* Effect.logInfo(`tagging ${tag} at ${sha}`);
  yield* run(
    "gh",
    [
      "api",
      "-X",
      "POST",
      `repos/${repository}/git/refs`,
      "-f",
      `ref=${REF_PREFIX}${tag}`,
      "-f",
      `sha=${sha}`,
    ],
    { env, show: true },
  ).pipe(Effect.retry({ schedule: Schedule.exponential(FIRST_RETRY), times: RETRIES }));
});

/** @internal */
export const currentRevision = Effect.fn(function* currentRevision({
  directory,
  manifest,
}: Workspace) {
  const tag = tagOf({ directory, ...manifest });
  if (!goesToNpm(manifest)) {
    const sha = yield* checkedOutCommit;
    return Option.some<Revision>({ tag, sha });
  }
  const built = yield* builtCommit(manifest);
  return pipe(
    built,
    Option.map((sha): Revision => ({ tag, sha })),
  );
});

/**
 * @hime5 msch.tags.origin
 * @internal
 */
export interface Origin {
  readonly untagged: boolean;
  readonly commit: Option.Option<string>;
}

/** @internal */
export const originOf = Effect.fn(function* originOf(
  tags: Tags,
  workspace: Workspace,
  npm: boolean,
) {
  if (npm) {
    const commit = yield* checkedOutCommit;
    return { untagged: false, commit: Option.some(commit) } satisfies Origin;
  }
  const { directory, manifest } = workspace;
  const tagged = yield* tagCommit(tags, tagOf({ directory, ...manifest }));
  if (Option.isSome(tagged)) {
    return { untagged: false, commit: tagged } satisfies Origin;
  }
  return yield* currentRevision(workspace).pipe(
    Effect.map(Option.map(({ sha }) => sha)),
    Effect.map((commit): Origin => ({ untagged: Option.isSome(commit), commit })),
    Effect.catchTag("ProvenanceNotShown", () =>
      Effect.succeed<Origin>({ untagged: true, commit: Option.none() }),
    ),
  );
});

/** @internal */
export const olderRevisions = Effect.fn(function* olderRevisions(
  tags: Tags,
  { directory, manifest }: Workspace,
) {
  if (!goesToNpm(manifest)) {
    return [];
  }
  const { name } = manifest;
  const repository = yield* repositoryOf;
  const published = yield* publishedManifests(name);
  const untagged = pipe(
    published,
    Rec.filter(claimsRepository(repository)),
    Rec.keys,
    Arr.filter((version) => isRelease(version) && version !== manifest.version),
    Arr.map((version) => ({ version, tag: tagOf({ directory, name, version }) })),
    Arr.filter(({ tag }) => !tags.has(tag)),
  );
  const found = yield* Effect.forEach(
    untagged,
    ({ version, tag }) =>
      provenanceCommit({ name, version }).pipe(
        Effect.map(Option.map((sha): Revision => ({ tag, sha }))),
        Effect.catchTag("ProvenanceNotShown", ({ message }) =>
          Effect.logInfo(message).pipe(Effect.as(Option.none<Revision>())),
        ),
      ),
    { concurrency: LOOKUP_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
