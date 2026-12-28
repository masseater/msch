import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Random, pipe } from "effect";

import { CHANGED_RUN_MARK } from "#/changed-run-mark/index.ts";

import { LIST_SEPARATOR, SUCCESS, attempted, recordPassed, report } from "./attempt.ts";
import type { Attempt, Plan } from "./attempt.ts";
import type { Invocation } from "./invocation.ts";
import { snapshotOf } from "./snapshot.ts";
import type { Unit } from "./units.ts";

/** @hime5 msch.run-changed.failure-code */
const FAILURE = 1;

const isSettled = ({ code, moved }: Attempt): boolean =>
  code !== SUCCESS || !Arr.isReadonlyArrayNonEmpty(moved);

const missingFrom = (units: readonly Unit[], others: readonly Unit[]): readonly string[] => {
  const keys = new Set(
    pipe(
      others,
      Arr.map(({ key }) => key),
    ),
  );
  return pipe(
    units,
    Arr.filter(({ key }) => !keys.has(key)),
    Arr.map(({ name }) => name),
  );
};

const unsettledIn = Effect.fn(function* unsettledIn(plan: Plan, moved: readonly string[]) {
  const { root, before, invocation } = plan;
  const after = yield* Effect.option(snapshotOf(root, invocation.runtime));
  if (Option.isNone(after)) {
    return moved;
  }
  const { units } = after.value;
  const gone = missingFrom(before.units, units);
  const settled = pipe(
    before.units,
    Arr.filter(({ name }) => Arr.contains(moved, name) && !Arr.contains(gone, name)),
  );
  yield* recordPassed(plan, settled);
  return Arr.dedupe([...gone, ...missingFrom(units, before.units)]);
});

const judged = Effect.fn(function* judged({ plan, moved }: Attempt) {
  const unsettled = yield* Option.match(plan, {
    onNone: () => Effect.succeed(moved),
    onSome: (found) => unsettledIn(found, moved),
  });
  if (!Arr.isReadonlyArrayNonEmpty(unsettled)) {
    return SUCCESS;
  }
  yield* report(
    `${Arr.join(unsettled, LIST_SEPARATOR)} changed again while the command ran, so no run checked the files as they are now. Run it again when nothing edits them`,
  );
  return FAILURE;
});

const marked = Effect.fn(function* marked(root: string) {
  const files = yield* RepositoryFiles;
  const mark = yield* Random.next;
  yield* files.writeFile(files.join(root, CHANGED_RUN_MARK), String(mark));
});

/** @internal */
export const runChanged = Effect.fn(function* runChanged(root: string, invocation: Invocation) {
  yield* marked(root);
  const first = yield* attempted(root, invocation);
  if (isSettled(first)) {
    return first.code;
  }
  yield* report(
    `${Arr.join(first.moved, LIST_SEPARATOR)} changed while the command ran, so it runs again`,
  );
  const second = yield* attempted(root, invocation);
  if (isSettled(second)) {
    return second.code;
  }
  return yield* judged(second);
});
