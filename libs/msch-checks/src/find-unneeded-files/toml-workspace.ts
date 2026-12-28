import { readTomlProgram, tomlEntries, tomlTables } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Option, pipe } from "effect";

/** @hime5 msch.toml-workspace.workspace-section */
const WORKSPACE_SECTION = "workspace";

/** @internal */
export const hasWorkspaceSection = (text: string): boolean =>
  pipe(
    readTomlProgram(text),
    Option.exists(
      (program) =>
        pipe(
          tomlTables(program),
          Arr.some((table) => Option.contains(Arr.head(table.resolvedKey), WORKSPACE_SECTION)),
        ) ||
        pipe(
          tomlEntries(program),
          Arr.some((entry) => Option.contains(Arr.head(entry.path), WORKSPACE_SECTION)),
        ),
    ),
  );
