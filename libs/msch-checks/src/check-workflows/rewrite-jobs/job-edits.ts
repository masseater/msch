import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isScalar } from "yaml";
import type { YAMLMap } from "yaml";

import { VERIFY_ACTION } from "#/check-workflows/shared-actions.ts";
import { fieldOf, lineStart, stepsOf, usesOf } from "#/check-workflows/yaml-nodes.ts";
import type { Edit } from "#/check-workflows/yaml-nodes.ts";

/** @hime5 msch.job-edits.start-release */
const START_RELEASE = "gh workflow run release.yml --ref main";

/** @hime5 msch.job-edits.replacement */
interface Replacement {
  readonly before: string;
  readonly after: string;
}

/** @hime5 msch.job-edits.release-condition */
const RELEASE_CONDITION: Replacement = {
  before: "github.ref == 'refs/heads/main' && github.event_name == 'push'",
  after: "github.ref == 'refs/heads/main'",
};

/** @hime5 msch.job-edits.verify-group */
const VERIFY_GROUP: Replacement = {
  before: `verify-\${{ github.ref }}`,
  after: `verify-\${{ github.ref }}-\${{ github.event_name }}`,
};

/** @hime5 msch.job-edits.runs */
const RUNS = "actions";

/** @hime5 msch.job-edits.daily-task */
const DAILY_TASK = "vp run daily";

/** @hime5 msch.job-edits.checkout */
const CHECKOUT = "actions/checkout";

/** @hime5 msch.job-edits.depth */
const DEPTH = "fetch-depth";

/** @hime5 msch.job-edits.commits-of-two-hours */
const COMMITS_OF_TWO_HOURS = "100";

const runOf = fieldOf("run");

const runs =
  (command: string) =>
  (job: YAMLMap): boolean =>
    pipe(
      stepsOf(job),
      Arr.some((step) => runOf(step) === command),
    );

const uses =
  (action: string) =>
  (step: unknown): boolean =>
    pipe(usesOf(step), Str.startsWith(`${action}@`));

/** @internal */
export const verifies = (job: YAMLMap): boolean =>
  pipe(stepsOf(job), Arr.some(uses(VERIFY_ACTION)));

const replacedWith =
  ({ before, after }: Replacement) =>
  (node: unknown): Option.Option<Edit> =>
    pipe(
      Option.liftPredicate(node, isScalar),
      Option.filter(({ value }) => value === before),
      Option.flatMapNullishOr(({ range }) => range),
      Option.map(([start, end]) => ({ start, end, text: after })),
    );

const conditionEdit = (job: YAMLMap): Option.Option<Edit> =>
  pipe(
    Option.liftPredicate(job, runs(START_RELEASE)),
    Option.map((releasing): unknown => releasing.get("if", true)),
    Option.flatMap(replacedWith(RELEASE_CONDITION)),
  );

const groupEdit = (job: YAMLMap): Option.Option<Edit> =>
  pipe(
    Option.liftPredicate(job, verifies),
    Option.map((verifying): unknown => verifying.getIn(["concurrency", "group"], true)),
    Option.flatMap(replacedWith(VERIFY_GROUP)),
  );

/** @hime5 msch.job-edits.setting */
interface Setting {
  readonly key: string;
  readonly value: string;
}

const settingEdit =
  (source: string, { key, value }: Setting) =>
  (settings: unknown): Option.Option<Edit> =>
    pipe(
      Option.liftPredicate(settings, isMap),
      Option.filter((listed) => listed.flow !== true && !listed.has(key)),
      Option.flatMap(({ items }) => Arr.head(items)),
      Option.flatMap((first) => Option.liftPredicate(first.key, isScalar)),
      Option.flatMapNullishOr(({ range }) => range),
      Option.map(([at]) => {
        const indent = pipe(source, Str.slice(lineStart({ source, offset: at }), at));
        return { start: at, end: at, text: `${key}: ${value}\n${indent}` };
      }),
    );

const permissionEdit =
  (source: string) =>
  (job: YAMLMap): Option.Option<Edit> =>
    pipe(
      Option.liftPredicate(job, verifies),
      Option.map((verifying): unknown => verifying.get("permissions", true)),
      Option.flatMap(settingEdit(source, { key: RUNS, value: "read" })),
    );

const depthEdits =
  (source: string) =>
  (job: YAMLMap): readonly Edit[] => {
    if (!runs(DAILY_TASK)(job)) {
      return [];
    }
    const deepened = settingEdit(source, { key: DEPTH, value: COMMITS_OF_TWO_HOURS });
    return pipe(
      stepsOf(job),
      Arr.filter(isMap),
      Arr.filter(uses(CHECKOUT)),
      Arr.map((step) => deepened(step.get("with", true))),
      Arr.getSomes,
    );
  };

/** @internal */
export const jobEdits =
  (source: string) =>
  (job: YAMLMap): readonly Edit[] => [
    ...Arr.getSomes([conditionEdit(job), groupEdit(job), permissionEdit(source)(job)]),
    ...depthEdits(source)(job),
  ];
