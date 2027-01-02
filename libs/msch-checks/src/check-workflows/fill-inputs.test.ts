import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { constant, constantFrom, oneof, record } from "fast-check";

import { fillInputs } from "./fill-inputs.ts";
import { catalogOf } from "./served-inputs.ts";
import { ACTIONS_REF, actionPath, pinned, workflowPath } from "./shared-actions.ts";

/** @hime5 msch.test.fill-inputs.runs */
const RUNS = 100;
/** @hime5 msch.test.fill-inputs.replay-seed */
const REPLAY_SEED = 1;
/** @hime5 msch.test.fill-inputs.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];
/** @hime5 msch.test.fill-inputs.authority */
const AUTHORITY = "libs/msch/src/check-workflows/fill-inputs.ts and repository#2281";
/** @hime5 msch.test.fill-inputs.task-names */
const TASK_NAMES: readonly string[] = ["ci", "verify", "check"];
/** @hime5 msch.test.fill-inputs.shard-counts */
const SHARD_COUNTS: readonly string[] = ['"1"', '"2"', '"4"'];
/** @hime5 msch.test.fill-inputs.own-values */
const OWN_VALUES: readonly string[] = ['""', '"npm"', '"cloudflare"'];
/** @hime5 msch.test.fill-inputs.secret-names */
const SECRET_NAMES: readonly string[] = ["TAKUMI_GUARD_TOKEN", "NPM_TOKEN", "DEPLOY_SECRET"];
/** @hime5 msch.test.fill-inputs.other-repos */
const OTHER_REPOS: readonly string[] = ["example/other", "acme/workflows", "org/ci"];

/** @hime5 msch.test.fill-inputs.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.fill-inputs.scenario-plan */
type ScenarioPlan =
  | { readonly kind: "agreed-inputs"; readonly task: string; readonly shards: string }
  | { readonly kind: "existing-with"; readonly task: string; readonly existingShards: string }
  | { readonly kind: "prefer-own"; readonly ownValue: string }
  | { readonly kind: "pass-secrets"; readonly secretName: string }
  | { readonly kind: "leave-others"; readonly otherRepo: string };

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 msch.test.fill-inputs.verify-action */
const VERIFY_ACTION =
  "inputs:\n  task:\n    required: true\n  shard:\n    required: true\n  shards:\n    required: true\n";

/** @hime5 msch.test.fill-inputs.credentials-action */
const CREDENTIALS_ACTION = "inputs:\n  only:\n    required: true\n";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 msch.test.fill-inputs.scenario-arb */
const scenarioArb = oneof(
  record({
    kind: constant("agreed-inputs"),
    task: constantFrom(...TASK_NAMES),
    shards: constantFrom(...SHARD_COUNTS),
  }),
  record({
    kind: constant("existing-with"),
    task: constantFrom(...TASK_NAMES),
    existingShards: constantFrom(...SHARD_COUNTS),
  }),
  record({ kind: constant("prefer-own"), ownValue: constantFrom(...OWN_VALUES) }),
  record({ kind: constant("pass-secrets"), secretName: constantFrom(...SECRET_NAMES) }),
  record({ kind: constant("leave-others"), otherRepo: constantFrom(...OTHER_REPOS) }),
);

const expectedAgreed = (task: string, shards: string): string =>
  `jobs:\n  verify:\n    steps:\n      - uses: <VERIFY>\n        with:\n          task: ${task}\n          shards: ${shards}\n  deploy:\n    steps: []\n`;

const expectedExisting = (task: string, existingShards: string): string =>
  `jobs:\n  verify:\n    steps:\n      - uses: <VERIFY>\n        with:\n          shards: ${existingShards}\n          task: ${task}\n      - run: vp run ci\n`;

const expectedSecrets = (secretName: string): string =>
  `jobs:\n  publish:\n    permissions:\n      contents: write\n    uses: <PUBLISH>\n    with:\n      workspace: \${{ inputs.workspace }}\n    secrets:\n      ${secretName}: \${{ secrets.${secretName} }}\n`;

const expectedFor = (
  plan: ScenarioPlan,
): { readonly filled: string; readonly disagreed?: string } => {
  if (plan.kind === "agreed-inputs") {
    return { filled: expectedAgreed(plan.task, plan.shards) };
  }
  if (plan.kind === "existing-with") {
    return { filled: expectedExisting(plan.task, plan.existingShards) };
  }
  if (plan.kind === "prefer-own") {
    return {
      filled: `jobs:\n  deploy:\n    steps:\n      - uses: <CREDENTIALS>\n        with:\n          only: ${plan.ownValue}\n      - uses: actions/checkout@v6\n`,
      disagreed:
        "jobs:\n  deploy:\n    steps:\n      - uses: <CREDENTIALS>\n      - uses: actions/checkout@v6\n",
    };
  }
  if (plan.kind === "pass-secrets") {
    return { filled: expectedSecrets(plan.secretName) };
  }
  return {
    filled: `jobs:\n  verify:\n    steps:\n      - uses: ${plan.otherRepo}/.github/shared-actions/verify@<REF>\n      - uses: ./.github/shared-actions/verify\n`,
  };
};

const catalogParams = (
  plan: ScenarioPlan,
): { readonly task: string; readonly shards: string; readonly secret: string } => {
  if (plan.kind === "agreed-inputs") {
    return { task: plan.task, shards: plan.shards, secret: "TAKUMI_GUARD_TOKEN" };
  }
  if (plan.kind === "existing-with") {
    return { task: plan.task, shards: '"1"', secret: "TAKUMI_GUARD_TOKEN" };
  }
  if (plan.kind === "pass-secrets") {
    return { task: "ci", shards: '"1"', secret: plan.secretName };
  }
  return { task: "ci", shards: '"1"', secret: "TAKUMI_GUARD_TOKEN" };
};

const publishWorkflow = (secret: string): string =>
  `on:\n  workflow_call:\n    inputs:\n      workspace:\n        type: string\n        required: true\n    secrets:\n      ${secret}:\n        required: true\njobs: {}\n`;

const verifyWorkflow = (task: string, shards: string): string =>
  lines(
    "jobs:",
    "  verify:",
    "    steps:",
    "      - uses: $/.github/shared-actions/verify",
    "        with:",
    `          task: ${task}`,
    `          shard: \${{ strategy.job-index }}`,
    `          shards: ${shards}`,
    "      - uses: $/.github/shared-actions/credentials",
    "        with:",
    "          only: npm",
    "      - uses: $/.github/shared-actions/credentials",
    "        with:",
    "          only: shared",
  );

const buildCatalog = (plan: ScenarioPlan): ReturnType<typeof catalogOf> => {
  const { task, shards, secret } = catalogParams(plan);
  return catalogOf([
    { name: ".github/shared-actions/verify/action.yml", source: VERIFY_ACTION },
    { name: ".github/shared-actions/credentials/action.yml", source: CREDENTIALS_ACTION },
    { name: ".github/workflows/publish.yml", source: publishWorkflow(secret) },
    { name: ".github/workflows/verify.yml", source: verifyWorkflow(task, shards) },
  ]);
};

const normalizeOutput = (text: string): string => {
  const verifyRef = pinned(actionPath("verify"));
  const credentialsRef = pinned(actionPath("credentials"));
  const publishRef = pinned(workflowPath("publish.yml"));
  return pipe(
    text,
    Str.replace(verifyRef, "<VERIFY>"),
    Str.replace(credentialsRef, "<CREDENTIALS>"),
    Str.replace(publishRef, "<PUBLISH>"),
    Str.replace(ACTIONS_REF, "<REF>"),
  );
};

const sourceFor = (plan: ScenarioPlan): string => {
  if (plan.kind === "agreed-inputs") {
    return `jobs:\n  verify:\n    steps:\n      - uses: ${pinned(actionPath("verify"))}\n  deploy:\n    steps: []\n`;
  }
  if (plan.kind === "existing-with") {
    return `jobs:\n  verify:\n    steps:\n      - uses: ${pinned(actionPath("verify"))}\n        with:\n          shards: ${plan.existingShards}\n      - run: vp run ci\n`;
  }
  if (plan.kind === "prefer-own") {
    return `jobs:\n  deploy:\n    steps:\n      - uses: ${pinned(actionPath("credentials"))}\n      - uses: actions/checkout@v6\n`;
  }
  if (plan.kind === "pass-secrets") {
    return `jobs:\n  publish:\n    permissions:\n      contents: write\n    uses: ${pinned(workflowPath("publish.yml"))}\n    with:\n      workspace: \${{ inputs.workspace }}\n`;
  }
  return `jobs:\n  verify:\n    steps:\n      - uses: ${plan.otherRepo}/.github/shared-actions/verify@${ACTIONS_REF}\n      - uses: ./.github/shared-actions/verify\n`;
};

oracleProperty({
  id: "msch.check-workflows.fill-inputs",
  owns: ["src/check-workflows/fill-inputs.ts#fillInputs"],
  law: {
    statement:
      "fillInputs inserts agreed required inputs for pinned shared actions, preserves existing with entries while skipping job-context expressions, prefers repository-own agreed values over disagreement, passes required reusable-workflow secrets as repository secrets, and leaves unpinned or external repository calls untouched.",
    authority: AUTHORITY,
    limits:
      "Evaluated on finite GitHub Actions workflow YAML documents calling verify, credentials, publish, and external actions.",
  },
  histories: { arbitrary: scenarioArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: expectedFor,
  driver: (plan, observe) => {
    const known = { catalog: buildCatalog(plan), own: {} };
    const source = sourceFor(plan);
    if (plan.kind === "prefer-own") {
      observe("disagreed", normalizeOutput(fillInputs(source, known)));
      const withOwn = {
        ...known,
        own: { ".github/shared-actions/credentials": { only: plan.ownValue } },
      };
      observe("filled", normalizeOutput(fillInputs(source, withOwn)));
      return;
    }
    observe("filled", normalizeOutput(fillInputs(source, known)));
  },
  check: (plan, observations, expected) => {
    const filledVerdict = checkField({
      observations,
      checkpoint: "filled",
      law: "fillInputs result",
      expected: expected.filled,
    });
    if (filledVerdict.kind === "violation") {
      return filledVerdict;
    }
    if (plan.kind === "prefer-own") {
      return checkField({
        observations,
        checkpoint: "disagreed",
        law: "fillInputs disagreed",
        expected: expected.disagreed,
      });
    }
    return pass;
  },
});
