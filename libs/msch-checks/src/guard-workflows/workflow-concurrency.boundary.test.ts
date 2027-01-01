import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fu4 } from "@r_masseater/fu4";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { workflowPolicy } from "./policy.ts";

/** @hime5 msch.test.workflow-concurrency.file */
const FILE = ".github/workflows/checks.yml";

/** @hime5 msch.test.workflow-concurrency.rules */
const RULES: readonly string[] = ["msch/workflow-concurrency", "msch/workflow-telemetry-action"];

/** @hime5 msch.test.workflow-concurrency.verify-step */
const VERIFY_STEP = "      - uses: masseater/ecosystems/.github/shared-actions/verify@0123";

/** @hime5 msch.test.workflow-concurrency.by-event */
const BY_EVENT = `checks-\${{ github.ref }}-\${{ github.event_name }}`;

/** @hime5 msch.test.workflow-concurrency.both-events */
const BOTH_EVENTS = "on: [push, schedule]";

const workflow = (...lines: readonly string[]): string => pipe([...lines, ""], Arr.join("\n"));

const concurrency = (group: string, ...rest: readonly string[]): readonly string[] => [
  "    concurrency:",
  `      group: ${group}`,
  ...rest,
];

/** @hime5 msch.test.workflow-concurrency.cancel */
const CANCEL = "      cancel-in-progress: true";

const findingsIn = Effect.fn(function* findingsIn(content: string) {
  const found = yield* lintFiles(fu4(), {
    files: { [FILE]: content },
    settings: workflowPolicy(),
  });
  return pipe(
    found,
    Arr.filter(({ rule }) => Arr.contains(RULES, rule)),
    Arr.map(({ rule, line }) => `${rule}:${String(line)}`),
  );
});

/** @hime5 msch.test.workflow-concurrency.accepted */
const ACCEPTED: readonly (readonly [string, string])[] = [
  [
    "a verify job that a later push cancels",
    workflow(
      BOTH_EVENTS,
      "jobs:",
      "  verify:",
      ...concurrency(BY_EVENT, CANCEL),
      "    steps:",
      VERIFY_STEP,
    ),
  ],
  [
    "a verify job of a pull request workflow that cancels as a whole",
    workflow(
      "on: pull_request",
      "concurrency:",
      "  group: checks",
      "  cancel-in-progress: true",
      "jobs:",
      "  verify:",
      "    steps:",
      "      - run: vp run verify",
    ),
  ],
  [
    "a verify job that only a schedule starts",
    workflow("on: schedule", "jobs:", "  cache:", "    steps:", VERIFY_STEP),
  ],
  [
    "a deploy and a release job that keep the default",
    workflow(
      BOTH_EVENTS,
      "jobs:",
      "  deploy:",
      ...concurrency("deploy"),
      "    uses: $/.github/workflows/deploy.yml",
      "  release:",
      ...concurrency("release"),
      "    steps:",
      "      - run: gh workflow run release.yml --ref main",
    ),
  ],
  [
    "a job that only plans what compat checks",
    workflow(
      BOTH_EVENTS,
      "jobs:",
      "  plan:",
      ...concurrency(BY_EVENT, CANCEL),
      "    steps:",
      "      - run: vp exec msch publish compat-plan",
    ),
  ],
  [
    "a verify job of a pull request that other workflows call",
    workflow(
      "on: [pull_request, workflow_call]",
      "jobs:",
      "  verify:",
      ...concurrency("checks", CANCEL),
      "    steps:",
      VERIFY_STEP,
    ),
  ],
  [
    "jobs of an unknown kind and calls of a shared workflow",
    workflow(
      "on: pull_request",
      "jobs:",
      "  title:",
      "    uses: masseater/ecosystems/.github/workflows/pr-title.yml@0123",
      "  result:",
      "    steps:",
      "      - uses: masseater/ecosystems/.github/shared-actions/verify-shards@0123",
    ),
  ],
];

/** @hime5 msch.test.workflow-concurrency.reported */
const REPORTED: readonly (readonly [string, string, string])[] = [
  [
    "a verify job without concurrency",
    workflow("on: push", "jobs:", "  verify:", "    steps:", "      - run: vp run ci"),
    "msch/workflow-concurrency:3",
  ],
  [
    "a verify job that waits for the old run",
    workflow(
      "on:",
      "  push:",
      "jobs:",
      "  verify:",
      ...concurrency(BY_EVENT),
      "    steps:",
      VERIFY_STEP,
    ),
    "msch/workflow-concurrency:4",
  ],
  [
    "a verify job whose push cancels the scheduled run",
    workflow(
      BOTH_EVENTS,
      "jobs:",
      "  verify:",
      ...concurrency("checks", CANCEL),
      "    steps:",
      VERIFY_STEP,
    ),
    "msch/workflow-concurrency:3",
  ],
  [
    "a deploy job that a later run cancels",
    workflow(
      "on: workflow_dispatch",
      "jobs:",
      "  production:",
      ...concurrency("deploy", CANCEL),
      "    steps:",
      "      - run: vp exec alchemy deploy",
    ),
    "msch/workflow-concurrency:3",
  ],
  [
    "a job that publishes a package and that a later run cancels",
    workflow(
      "on: workflow_dispatch",
      "jobs:",
      "  package:",
      ...concurrency("package", CANCEL),
      "    steps:",
      "      - run: vp exec msch publish npm libs/acme",
    ),
    "msch/workflow-concurrency:3",
  ],
  [
    "the action that sends the email address of the author",
    workflow(
      "on: workflow_dispatch",
      "jobs:",
      "  telemetry:",
      "    steps:",
      "      - uses: dash0hq/otel-cicd-action@v4",
    ),
    "msch/workflow-telemetry-action:5",
  ],
];

layer(nodeServicesLayer)("workflow concurrency", (it) => {
  it.effect.each(ACCEPTED)("accepts %s", ([, content]) =>
    Effect.gen(function* accepts() {
      const found = yield* findingsIn(content);

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect.each(REPORTED)("reports %s", ([, content, finding]) =>
    Effect.gen(function* reports() {
      const found = yield* findingsIn(content);

      expect(found).toStrictEqual([finding]);
    }),
  );
});
