import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { pinned, SETUP_ACTION, VERIFY_ACTION } from "#/check-workflows/shared-actions.ts";

import { rewriteDocument } from "./rewrite-document.ts";

/** @hime5 msch.test.job-edits.runs */
const RUNS = 100;

/** @hime5 msch.test.job-edits.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.job-edits.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.job-edits.most-jobs */
const MOST_JOBS = 4;

/** @hime5 msch.test.job-edits.setup */
const SETUP = "<SETUP>";

/** @hime5 msch.test.job-edits.verify */
const VERIFY = "<VERIFY>";

/** @hime5 msch.test.job-edits.checkouts */
const CHECKOUTS: readonly (readonly string[])[] = [
  [],
  ["persist-credentials: false"],
  ["path: source", "persist-credentials: false"],
  ["fetch-depth: 2", "persist-credentials: false"],
];

/** @hime5 msch.test.job-edits.setup-step */
const SETUP_STEP = [
  `      - uses: ${SETUP}`,
  "        with:",
  '          cache: "true"',
  '          toolchain: "none"',
];

/** @hime5 msch.test.job-edits.steps */
const STEPS = {
  verify: [...SETUP_STEP, `      - uses: ${VERIFY}`],
  release: ["      - run: gh workflow run release.yml --ref main"],
  deploy: ["      - run: ./deploy.sh"],
  daily: [...SETUP_STEP, "      - run: vp run daily"],
} as const;

/** @hime5 msch.test.job-edits.after-a-push */
const AFTER_A_PUSH = "github.ref == 'refs/heads/main' && github.event_name == 'push'";

/** @hime5 msch.test.job-edits.after-every-run */
const AFTER_EVERY_RUN = "github.ref == 'refs/heads/main'";

/** @hime5 msch.test.job-edits.conditions */
const CONDITIONS = [AFTER_A_PUSH, AFTER_EVERY_RUN, "github.repository == 'owner/name'", "always()"];

/** @hime5 msch.test.job-edits.read-runs */
const READ_RUNS = "actions: read";

/** @hime5 msch.test.job-edits.grants */
const GRANTS: readonly (readonly string[])[] = [
  [],
  ["contents: read"],
  ["contents: read", "id-token: write"],
  ["actions: write"],
  [READ_RUNS, "contents: read"],
];

/** @hime5 msch.test.job-edits.shared-group */
const SHARED_GROUP = `verify-\${{ github.ref }}`;

/** @hime5 msch.test.job-edits.event-group */
const EVENT_GROUP = `verify-\${{ github.ref }}-\${{ github.event_name }}`;

/** @hime5 msch.test.job-edits.groups */
const GROUPS: readonly (readonly string[])[] = [
  [],
  [SHARED_GROUP],
  [EVENT_GROUP],
  ["deploy-production"],
];

/** @hime5 msch.test.job-edits.job */
interface Job {
  readonly group: readonly string[];
  readonly work: keyof typeof STEPS;
  readonly condition: string;
  readonly grants: readonly string[];
  readonly checkout: readonly string[];
}

const permissionLines = (grants: readonly string[]): readonly string[] =>
  pipe(
    grants,
    Arr.match({
      onEmpty: () => ["    permissions: {}"],
      onNonEmpty: (given) => [
        "    permissions:",
        ...pipe(
          given,
          Arr.map((grant) => `      ${grant}`),
        ),
      ],
    }),
  );

const checkoutLines = (inputs: readonly string[]): readonly string[] =>
  pipe(
    inputs,
    Arr.match({
      onEmpty: () => ["      - uses: actions/checkout@v7"],
      onNonEmpty: (given) => [
        "      - uses: actions/checkout@v7",
        "        with:",
        ...pipe(
          given,
          Arr.map((input) => `          ${input}`),
        ),
      ],
    }),
  );

const groupLines = (group: readonly string[]): readonly string[] =>
  pipe(
    group,
    Arr.flatMap((name) => ["    concurrency:", `      group: ${name}`]),
  );

const jobLines = (
  { work, condition, group, grants, checkout }: Job,
  index: number,
): readonly string[] => [
  `  job-${index}:`,
  `    if: ${condition}`,
  ...groupLines(group),
  ...permissionLines(grants),
  "    steps:",
  ...checkoutLines(checkout),
  ...STEPS[work],
];

const workflowOf = (jobs: readonly Job[]): string =>
  pipe(["jobs:", ...pipe(jobs, Arr.flatMap(jobLines)), ""], Arr.join("\n"));

const isGranted = (grants: readonly string[]): boolean =>
  pipe(grants, Arr.some(Str.startsWith("actions:")));

const isDeep = (checkout: readonly string[]): boolean =>
  pipe(checkout, Arr.some(Str.startsWith("fetch-depth:")));

const expectedGrants = (grants: readonly string[]): readonly string[] => {
  if (Arr.isReadonlyArrayEmpty(grants) || isGranted(grants)) {
    return grants;
  }
  return [READ_RUNS, ...grants];
};

const expectedGroup = (group: readonly string[]): readonly string[] => {
  if (Arr.contains(group, SHARED_GROUP)) {
    return [EVENT_GROUP];
  }
  return group;
};

const expectedOf = (job: Job): Job => {
  const { checkout } = job;
  if (job.work === "daily" && Arr.isReadonlyArrayNonEmpty(checkout) && !isDeep(checkout)) {
    return { ...job, checkout: ["fetch-depth: 100", ...checkout] };
  }
  if (job.work === "release" && job.condition === AFTER_A_PUSH) {
    return { ...job, condition: AFTER_EVERY_RUN };
  }
  if (job.work === "verify") {
    return { ...job, grants: expectedGrants(job.grants), group: expectedGroup(job.group) };
  }
  return job;
};

const rewritten = (workflow: string): string => {
  const source = pipe(
    workflow,
    Str.replaceAll(SETUP, pinned(SETUP_ACTION)),
    Str.replaceAll(VERIFY, pinned(VERIFY_ACTION)),
  );
  return pipe(
    rewriteDocument({ source, localSetups: new Set() }).source,
    Str.replaceAll(pinned(SETUP_ACTION), SETUP),
    Str.replaceAll(pinned(VERIFY_ACTION), VERIFY),
  );
};

/** @hime5 msch.test.job-edits.workflow-arb */
const workflowArb = array(
  record({
    work: constantFrom("verify" as const, "release" as const, "deploy" as const, "daily" as const),
    condition: constantFrom(...CONDITIONS),
    group: constantFrom(...GROUPS),
    grants: constantFrom(...GRANTS),
    checkout: constantFrom(...CHECKOUTS),
  }),
  { minLength: AT_LEAST, maxLength: MOST_JOBS },
);

oracleProperty({
  id: "msch.check-workflows.job-edits",
  owns: ["src/check-workflows/rewrite-jobs/job-edits.ts#jobEdits"],
  law: {
    statement:
      "The job that starts the release workflow runs after every verify run of main that passed, whatever started that run, a job that runs the shared verify action may read the runs before it and waits only for runs that the same kind of event started, so a scheduled run never replaces the waiting run of a push, after which other jobs deploy, and a job that runs the daily task checks out enough commits to know which versions the branch held two hours ago. No other condition, group, permission or checkout changes, and a second pass changes nothing.",
    authority: "libs/msch/src/check-workflows/ci-drift.ts",
    limits:
      "Permissions that a job does not list line by line stay as they are, because the verify action then says what it cannot read, and so does a checkout without inputs, because the daily task then says what it cannot tell.",
  },
  histories: { arbitrary: workflowArb, runs: RUNS, fixedSeeds: [REPLAY_SEED] },
  model: (jobs) => {
    const expected = pipe(jobs, Arr.map(expectedOf), workflowOf);
    return { once: expected, twice: expected };
  },
  driver: (jobs, observe) => {
    const once = rewritten(workflowOf(jobs));
    observe("written", { once, twice: rewritten(once) });
  },
  check: (_jobs, observations, expected) => {
    const [written = { value: "no observation" }] = observations;
    return differs("written", "only the four rules change a job", written.value, expected) ?? pass;
  },
});
