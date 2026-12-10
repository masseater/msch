import { Array as Arr, Option, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";

/** @hime5 msch.toml-workspace.workspace-section */
const WORKSPACE_SECTION = "workspace";

/** @internal */
export const hasWorkspaceSection = (text: string): boolean =>
  pipe(
    Option.liftThrowable(() => parseTOML(text))(),
    Option.exists((program) =>
      pipe(
        program.body,
        Arr.flatMap((top) => top.body),
        Arr.some(
          (node) =>
            node.type === "TOMLTable" &&
            Option.contains(Arr.head(node.resolvedKey), WORKSPACE_SECTION),
        ),
      ),
    ),
  );
