import { fu4 } from "@r_masseater/fu4";
import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { onlineAuditsOf } from "@r_masseater/msch-checks/guard-workflows";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { problemAtPosition, problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { checkSettings } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { derivedWorkflows } from "#/repository-config/index.ts";

/** @hime5 msch.check-actions.rule */
const RULE: Parameters<typeof problemInFile>[0] = "action-advisory";

/** @hime5 msch.check-actions.not-run */
const NOT_RUN: Parameters<typeof problemInFile>[0] = "failed-lookup";

/** @hime5 msch.check-actions.file-start */
const FILE_START = 1;

type Finding = Effect.Success<ReturnType<typeof checkSettings>>["findings"][number];
type Problem = ReturnType<ReturnType<typeof problemInFile>>;

const installsMsch = Effect.fn(function* installsMsch(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.exists(({ dependencies, devDependencies }) =>
      Rec.has({ ...dependencies, ...devDependencies }, SELF_NAME),
    ),
  );
});

const problemOf =
  (join: (file: string) => string) =>
  ({ rule, file, line = FILE_START, column = FILE_START, message }: Finding): Problem =>
    problemAtPosition(RULE)(
      join(file),
      { line, column },
      `${rule}: ${message}. Move a reported action to a version of its own repository without the report. When GitHub did not answer, run the audit again with GH_TOKEN set.`,
    );

/** @internal */
export const checkActions = Effect.fn(function* checkActions(root: string) {
  const files = yield* RepositoryFiles;
  const { workflows } = yield* derivedWorkflows(root);
  const checked = yield* installsMsch(root);
  if (!workflows || !checked) {
    return [];
  }
  return yield* checkSettings(fu4(), { root, settings: onlineAuditsOf() }).pipe(
    Effect.match({
      onFailure: (failure) => [
        problemInFile(NOT_RUN)(
          files.join(root, ".github"),
          `fu4 could not ask GitHub about the actions: ${String(failure)}`,
        ),
      ],
      onSuccess: ({ findings }) =>
        pipe(findings, Arr.map(problemOf((file) => files.join(root, file)))),
    }),
  );
});
