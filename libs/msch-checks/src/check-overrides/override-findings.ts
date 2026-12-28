import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, pipe } from "effect";

import { VerdictSchema } from "./override-resolution.ts";
import type { OverrideKey, OverrideReport } from "./override-resolution.ts";

type Problem = Parameters<typeof describeFinding>[0];

const describeVersions = (versions: readonly string[]): string =>
  Option.getOrElse(
    Option.liftPredicate(Arr.join(versions, ","), (joined) => joined !== ""),
    () => "-",
  );

const describeChanges = (report: OverrideReport): string => {
  const versions = pipe(
    report.changes,
    Arr.map(
      (change) =>
        `${change.name} ${describeVersions(change.before)} -> ${describeVersions(change.after)}`,
    ),
  );
  const contexts = Arr.filter(["the peer contexts"], () => report.peerContextsChanged);
  const links = pipe(
    report.relinked,
    Arr.map((dependent) => `the dependencies of ${dependent}`),
  );
  return Arr.join([...versions, ...contexts, ...links], "; ");
};

/** @hime5 msch.override-findings.located-override */
export interface LocatedOverride extends OverrideKey {
  readonly file: string;
}

export const overrideProblem =
  (located: LocatedOverride) =>
  (report: OverrideReport): Option.Option<Problem> => {
    const at = { file: located.file, line: located.line, column: located.column };
    if (report.verdict === VerdictSchema.enums.unused) {
      return Option.some({
        ...at,
        rule: "unused-override",
        message: `Every package resolves the same way without the override ${report.key}. Remove it.`,
      });
    }
    if (report.verdict === VerdictSchema.enums.verify) {
      return Option.some({
        ...at,
        rule: "removable-override",
        message: `Removing the override ${report.key} changes ${describeChanges(report)} without new peer issues or advisories. Remove it and run verify.`,
      });
    }
    return Option.none();
  };

export const unjudgedOverride = (
  { file, line, column, key }: LocatedOverride,
  reason: string,
): Problem => ({
  file,
  line,
  column,
  rule: "unjudged-override",
  message: `msch could not judge the override ${key}. ${reason}`,
});
