import { layer } from "@effect/vitest";
import { Array as Arr, ConfigProvider, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { committedRepositoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { checkOwnerMarkers } from "./owner-markers.ts";

const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "base" });

const BEFORE = {
  "AGENTS.md": "Use tabs. (owner, 2026-12-01)\nKeep it short. (owner, 2026-11-20)\n",
  "notes.md": "Plain text.\n",
};

const AFTER = {
  "AGENTS.md": "Keep it short. (owner, 2026-11-20)\n",
  "notes.md": "Use tabs. (owner, 2026-12-01)\n",
};

const FLAGGED = ["AGENTS.md owner-decision-removed"];

const KEPT = {
  "AGENTS.md": "Use spaces. (owner, 2026-12-01)\nKeep it short. (owner, 2026-11-20)\n",
  "notes.md": "Plain text.\n",
};

const reportedFor = Effect.fn("reportedFor")(function* reportedFor(
  message: string,
  after: Readonly<Record<string, string>> = AFTER,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* committedRepositoryWith(BEFORE, after, message);
  const problems = yield* checkOwnerMarkers(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
  );
  return pipe(
    problems,
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
  );
});

layer(fixtureLayer)("owner markers", (it) => {
  it.effect("flags a removed marker when no commit carries a trailer", () =>
    Effect.gen(function* check() {
      const reported = yield* reportedFor("docs: move a rule");
      expect(reported).toStrictEqual(FLAGGED);
    }),
  );
  it.effect("accepts the removal when a commit names the new place", () =>
    Effect.gen(function* check() {
      const reported = yield* reportedFor("docs: move a rule\n\nOwner-Decision-Moved: notes.md");
      expect(reported).toStrictEqual([]);
    }),
  );
  it.effect("accepts the removal when a commit quotes the owner's words", () =>
    Effect.gen(function* check() {
      const reported = yield* reportedFor(
        'docs: drop a rule\n\nOwner-Decision-Revoked: "tabs are fine now"',
      );
      expect(reported).toStrictEqual([]);
    }),
  );
  it.effect("rejects an empty trailer", () =>
    Effect.gen(function* check() {
      const reported = yield* reportedFor("docs: move a rule\n\nOwner-Decision-Moved:");
      expect(reported).toStrictEqual(FLAGGED);
    }),
  );
  it.effect("accepts an edit that keeps every marker", () =>
    Effect.gen(function* check() {
      const reported = yield* reportedFor("docs: reword a rule", KEPT);
      expect(reported).toStrictEqual([]);
    }),
  );
});
