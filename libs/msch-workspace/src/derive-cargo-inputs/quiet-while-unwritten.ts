import type { Option } from "effect";
import { Array as Arr, Effect } from "effect";

/** @internal */
export const quietWhileUnwritten = ({
  output,
  unwritten,
}: {
  readonly output: string;
  readonly unwritten: readonly string[];
}): Effect.Effect<Option.Option<never>, string> => {
  if (Arr.isReadonlyArrayNonEmpty(unwritten)) {
    return Effect.succeedNone;
  }
  return Effect.fail(output);
};
