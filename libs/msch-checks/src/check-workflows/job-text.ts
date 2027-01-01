import { Array as Arr, Predicate, pipe } from "effect";

import { pinned } from "./shared-actions.ts";

/**
 * @hime5 msch.job-text.reusable-job
 * @internal
 */
export interface ReusableJob {
  readonly name: string;
  readonly needs: readonly string[];
  readonly condition: string;
  readonly permissions: readonly string[];
  readonly uses: string;
  readonly secrets?: readonly string[];
}

/** @internal */
export const jobSection = (
  heading: string,
  lines: readonly string[] | undefined,
): readonly string[] => {
  if (Predicate.isUndefined(lines) || Arr.isReadonlyArrayEmpty(lines)) {
    return [];
  }
  return [
    `    ${heading}:`,
    ...pipe(
      lines,
      Arr.map((line) => `      ${line}`),
    ),
  ];
};

/** @internal */
export const reusableJobText = (job: ReusableJob): string =>
  pipe(
    [
      "",
      `  ${job.name}:`,
      `    needs: [${Arr.join(job.needs, ", ")}]`,
      `    if: ${job.condition}`,
      ...jobSection("permissions", job.permissions),
      `    uses: ${pinned(job.uses)}`,
      ...jobSection("secrets", job.secrets),
    ],
    Arr.map((line) => `${line}\n`),
    Arr.join(""),
  );
