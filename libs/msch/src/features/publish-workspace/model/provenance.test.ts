import { it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
import { describe, expect } from "vite-plus/test";

import { commitOf } from "./provenance.ts";

/**
 * Commit hash the fake provenance statement says the package was built from.
 * @hime5 msch.test.provenance.commit
 */
const COMMIT = "96fe341bd3d6424ab030d29e0df8ea94ff8d0e31";

/**
 * Repository the publish runs in, whose built commit is the one to read.
 * @hime5 msch.test.provenance.this-repository
 */
const THIS_REPOSITORY = "example-org/tools";

/** Codec that turns the fake provenance statement into JSON text. */
const Json = Schema.fromJsonString(Schema.Unknown);

/**
 * Fake in-toto provenance statement saying the package was built from a repository's main branch.
 */
const statementBuiltIn = (repository: string): unknown => ({
  predicate: {
    buildDefinition: {
      resolvedDependencies: [
        {
          uri: `git+https://github.com/${repository}@refs/heads/main`,
          digest: { gitCommit: COMMIT },
        },
      ],
    },
  },
});

/** Reads the built commit out of an encoded provenance statement for a given repository. */
const commitBuiltIn = (
  repository: string,
): Effect.Effect<Option.Option<string>, Schema.SchemaError> =>
  Schema.encodeEffect(Json)(statementBuiltIn(repository)).pipe(
    Effect.map(btoa),
    Effect.flatMap(commitOf(THIS_REPOSITORY)),
  );

/**
 * Checks that the commit is found when the package was built from this repository.
 * @hime5 msch.test.provenance.reads-own-commit
 */
const readsOwnCommit = Effect.gen(function* readsOwnCommit() {
  const found = yield* commitBuiltIn(THIS_REPOSITORY);

  expect(found).toStrictEqual(Option.some(COMMIT));
});

/**
 * Checks that no commit is found when the package was built from another repository.
 * @hime5 msch.test.provenance.ignores-other-repository
 */
const ignoresOtherRepository = Effect.gen(function* ignoresOtherRepository() {
  const found = yield* commitBuiltIn("example-org/site");

  expect(found).toStrictEqual(Option.none());
});

describe("provenance commit", () => {
  it.effect("reads the commit built from this repository", () => readsOwnCommit);

  it.effect("ignores a commit built from another repository", () => ignoresOtherRepository);
});
