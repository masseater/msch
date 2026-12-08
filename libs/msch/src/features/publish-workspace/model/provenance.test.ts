import { it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
import { describe, expect } from "vite-plus/test";

import { commitOf } from "./provenance.ts";

/** @hime5 msch.test.provenance.commit Commit hash the fake provenance statement says the package was built from. */
const COMMIT = "96fe341bd3d6424ab030d29e0df8ea94ff8d0e31";

/** @hime5 msch.test.provenance.this-repository Repository the publish runs in, whose built commit is the one to read. */
const THIS_REPOSITORY = "example-org/tools";

const Json = Schema.fromJsonString(Schema.Unknown);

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

const commitBuiltIn = (
  repository: string,
): Effect.Effect<Option.Option<string>, Schema.SchemaError> =>
  Schema.encodeEffect(Json)(statementBuiltIn(repository)).pipe(
    Effect.map(btoa),
    Effect.flatMap(commitOf(THIS_REPOSITORY)),
  );

/** @hime5 msch.test.provenance.reads-own-commit Checks that the commit is found when the package was built from this repository. */
const readsOwnCommit = Effect.gen(function* readsOwnCommit() {
  const found = yield* commitBuiltIn(THIS_REPOSITORY);

  expect(found).toStrictEqual(Option.some(COMMIT));
});

/** @hime5 msch.test.provenance.ignores-other-repository Checks that no commit is found when the package was built from another repository. */
const ignoresOtherRepository = Effect.gen(function* ignoresOtherRepository() {
  const found = yield* commitBuiltIn("example-org/site");

  expect(found).toStrictEqual(Option.none());
});

describe("provenance commit", () => {
  it.effect("reads the commit built from this repository", () => readsOwnCommit);

  it.effect("ignores a commit built from another repository", () => ignoresOtherRepository);
});
