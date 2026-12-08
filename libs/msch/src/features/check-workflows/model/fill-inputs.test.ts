import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { fillInputs } from "./fill-inputs.ts";
import type { Known } from "./fill-inputs.ts";
import { catalogOf } from "./served-inputs.ts";
import { ACTIONS_REF, actionPath, pinned, workflowPath } from "./shared-actions.ts";
import { lines } from "./workflow-fixture.test.support.ts";

/** @hime5 msch.test.fill-inputs.verify The pinned reference of the shared verify action the samples call. */
const VERIFY = pinned(actionPath("verify"));
/** @hime5 msch.test.fill-inputs.credentials The pinned reference of the shared credentials action the samples call. */
const CREDENTIALS = pinned(actionPath("credentials"));
/** @hime5 msch.test.fill-inputs.publish The pinned reference of the shared publish workflow the samples call. */
const PUBLISH = pinned(workflowPath("publish.yml"));

/** @hime5 msch.test.fill-inputs.served The required inputs and secrets of the sample shared actions at the pinned commit. */
const SERVED = catalogOf([
  {
    name: ".github/shared-actions/verify/action.yml",
    source: lines(
      "inputs:",
      "  task:",
      "    required: true",
      "  shard:",
      "    required: true",
      "  shards:",
      "    required: true",
    ),
  },
  {
    name: ".github/shared-actions/credentials/action.yml",
    source: lines("inputs:", "  only:", "    required: true"),
  },
  {
    name: ".github/workflows/publish.yml",
    source: lines(
      "on:",
      "  workflow_call:",
      "    inputs:",
      "      workspace:",
      "        type: string",
      "        required: true",
      "    secrets:",
      "      TAKUMI_GUARD_TOKEN:",
      "        required: true",
      "jobs: {}",
    ),
  },
  {
    name: ".github/workflows/verify.yml",
    source: lines(
      "jobs:",
      "  verify:",
      "    steps:",
      "      - uses: $/.github/shared-actions/verify",
      "        with:",
      "          task: ci",
      `          shard: \${{ strategy.job-index }}`,
      '          shards: "1"',
      "      - uses: $/.github/shared-actions/credentials",
      "        with:",
      "          only: npm",
      "      - uses: $/.github/shared-actions/credentials",
      "        with:",
      "          only: shared",
    ),
  },
]);

/** @hime5 msch.test.fill-inputs.known What the fill knows in the samples: the served catalog and no values of the repository itself. */
const KNOWN: Known = { catalog: SERVED, own: {} };

const writesAgreedInputs = (): void => {
  const filled = fillInputs(
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${VERIFY}`,
      "  deploy:",
      "    steps: []",
    ),
    KNOWN,
  );

  expect(filled).toBe(
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${VERIFY}`,
      "        with:",
      "          task: ci",
      '          shards: "1"',
      "  deploy:",
      "    steps: []",
    ),
  );
};

const addsToExistingWith = (): void => {
  const filled = fillInputs(
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${VERIFY}`,
      "        with:",
      '          shards: "4"',
      "      - run: vp run ci",
    ),
    KNOWN,
  );

  expect(filled).toBe(
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${VERIFY}`,
      "        with:",
      '          shards: "4"',
      "          task: ci",
      "      - run: vp run ci",
    ),
  );
};

const prefersOwnValues = (): void => {
  const source = lines(
    "jobs:",
    "  deploy:",
    "    steps:",
    `      - uses: ${CREDENTIALS}`,
    "      - uses: actions/checkout@v6",
  );

  expect(fillInputs(source, KNOWN)).toBe(source);
  expect(
    fillInputs(source, {
      ...KNOWN,
      own: { ".github/shared-actions/credentials": { only: '""' } },
    }),
  ).toBe(
    lines(
      "jobs:",
      "  deploy:",
      "    steps:",
      `      - uses: ${CREDENTIALS}`,
      "        with:",
      '          only: ""',
      "      - uses: actions/checkout@v6",
    ),
  );
};

const passesSecrets = (): void => {
  const filled = fillInputs(
    lines(
      "jobs:",
      "  publish:",
      "    permissions:",
      "      contents: write",
      `    uses: ${PUBLISH}`,
      "    with:",
      `      workspace: \${{ inputs.workspace }}`,
    ),
    KNOWN,
  );

  expect(filled).toBe(
    lines(
      "jobs:",
      "  publish:",
      "    permissions:",
      "      contents: write",
      `    uses: ${PUBLISH}`,
      "    with:",
      `      workspace: \${{ inputs.workspace }}`,
      "    secrets:",
      `      TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
    ),
  );
};

const leavesOthersAlone = (): void => {
  const source = lines(
    "jobs:",
    "  verify:",
    "    steps:",
    `      - uses: example/other/.github/shared-actions/verify@${ACTIONS_REF}`,
    "      - uses: ./.github/shared-actions/verify",
  );

  expect(fillInputs(source, KNOWN)).toBe(source);
};

describe("fillInputs", () => {
  it.effect(
    "writes the required inputs that the calls of the pinned commit agree on into a call without them",
    () => Effect.sync(writesAgreedInputs),
  );

  it.effect(
    "adds what is missing to an existing with and leaves out a value the calls give from the job's context",
    () => Effect.sync(addsToExistingWith),
  );

  it.effect(
    "prefers the value that the repository's own calls agree on and writes nothing when no one agrees",
    () => Effect.sync(prefersOwnValues),
  );

  it.effect(
    "passes a reusable workflow's required secrets as the repository secrets of the same name",
    () => Effect.sync(passesSecrets),
  );

  it.effect("leaves calls of other repositories and of other commits' files alone", () =>
    Effect.sync(leavesOthersAlone),
  );
});
