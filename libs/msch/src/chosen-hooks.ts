import { installIn } from "@r_masseater/vpa";
import { Array as Arr, Option, pipe } from "effect";

import { commitFile, commitMessage, pushed, staged } from "./run-hooks.ts";

/** @hime5 msch.chosen-hooks.hook-input */
export interface HookInput {
  readonly prepare: boolean;
  readonly staged: boolean;
  readonly prePush: boolean;
  readonly commitMsg: Option.Option<string>;
  readonly message: Option.Option<string>;
}

/** @hime5 msch.chosen-hooks.hook */
type Hook = ReturnType<
  typeof commitFile | typeof commitMessage | typeof installIn | typeof pushed | typeof staged
>;

const when = (chosen: boolean, hook: Hook): Option.Option<Hook> =>
  pipe(
    Option.some(hook),
    Option.filter(() => chosen),
  );

/** @internal */
export const chosenHooks = (input: HookInput, root: string): readonly Hook[] => {
  const linted = [
    pipe(
      input.commitMsg,
      Option.map((file): Hook => commitFile(root, file)),
    ),
    pipe(
      input.message,
      Option.map((text): Hook => commitMessage(root, text)),
    ),
  ];
  return Arr.getSomes([
    when(input.prepare, installIn(root)),
    when(input.staged, staged(root)),
    when(input.prePush, pushed(root)),
    ...linted,
  ]);
};
