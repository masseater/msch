import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { valueFor } from "./fill-inputs.ts";
import type { Known } from "./fill-inputs.ts";
import { pinnedCatalog } from "./pinned-catalog.ts";
import { agreedValues, callsIn, missingOf, targetOf, undeclaredOf } from "./served-inputs.ts";
import type { Call, Named } from "./served-inputs.ts";
import { ACTIONS_REF } from "./shared-actions.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.shared-inputs.rule */
const RULE: RuleName = "shared-input";
/** @hime5 msch.shared-inputs.read-concurrency */
const READ_CONCURRENCY = 8;
/** @hime5 msch.shared-inputs.first */
const FIRST = 0;

/** @hime5 msch.shared-inputs.located */
interface Located extends Named {
  readonly file: string;
  readonly calls: readonly Call[];
}

const inputMessage = (known: Known, call: Call, name: string): string => {
  const writable = Option.isSome(valueFor(known, call.target)(name));
  const start = `\`${call.uses}\` leaves out the input \`${name}\`, which the pinned version requires; GitHub runs the action with it empty.`;
  if (writable) {
    return `${start} Run \`msch ci\`, which writes the value that the other calls agree on.`;
  }
  return `${start} The other calls do not agree on a value that \`msch ci\` could write, so give it the value this job needs.`;
};

const undeclaredMessage = (call: Call, name: string): string =>
  `\`${call.uses}\` passes the input \`${name}\`, which the pinned version does not declare, so GitHub ignores it. Remove it.`;

const secretMessage = (call: Call, name: string): string =>
  `\`${call.uses}\` leaves out the secret \`${name}\`, which the pinned workflow requires. Run \`msch ci\`, which passes the repository secret of the same name.`;

const problemsOf =
  (known: Known) =>
  ({ file, source, calls }: Located): readonly Problem[] => {
    const at = problemAtIndex(RULE)(file, source);
    return pipe(
      calls,
      Arr.flatMap((call) =>
        Option.match(Rec.get(known.catalog, call.target), {
          onNone: (): readonly Problem[] => [],
          onSome: ({ declared }) => {
            const missing = missingOf(call, declared);
            return [
              ...pipe(
                missing.inputs,
                Arr.map((name) => at(call.at, inputMessage(known, call, name))),
              ),
              ...pipe(
                undeclaredOf(call, declared),
                Arr.map((name) => at(call.at, undeclaredMessage(call, name))),
              ),
              ...pipe(
                missing.secrets,
                Arr.map((name) => at(call.at, secretMessage(call, name))),
              ),
            ];
          },
        }),
      ),
    );
  };

const unreadable = ({ file, source }: Located): Problem =>
  problemAtIndex(RULE)(file, source)(
    FIRST,
    `calls the shared actions of \`${ACTIONS_REF}\`, but msch could not fetch that commit to read the inputs they require. Check the network and run the check again.`,
  );

/** @internal */
export const checkSharedInputs = Effect.fn(function* checkSharedInputs(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = pipe(
    listed,
    Arr.filter((name) => Option.isSome(targetOf(name))),
  );
  const read = yield* Effect.forEach(
    names,
    (name) => {
      const file = files.join(root, name);
      return files.readFile(file).pipe(
        Effect.map(
          Option.map((source): Located => ({
            file,
            name,
            source,
            calls: pipe(
              callsIn(source),
              Arr.filter(({ pinned }) => pinned),
            ),
          })),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  const calling = pipe(
    Arr.getSomes(read),
    Arr.filter(({ calls }) => Arr.isReadonlyArrayNonEmpty(calls)),
  );
  if (Arr.isReadonlyArrayEmpty(calling)) {
    return [];
  }
  const catalog = yield* pinnedCatalog(root);
  const own = agreedValues(
    pipe(
      calling,
      Arr.flatMap(({ calls }) => calls),
    ),
  );
  return Option.match(catalog, {
    onNone: () => pipe(calling, Arr.map(unreadable)),
    onSome: (found) => pipe(calling, Arr.flatMap(problemsOf({ catalog: found, own }))),
  });
});
