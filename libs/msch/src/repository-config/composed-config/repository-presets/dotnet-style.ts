import { baseName, hasExtension, isInside, join, parent } from "@r_masseater/quinvaro";
import { definePreset } from "@r_masseater/vpa-presets";
import { Array as Arr, pipe } from "effect";

import type { WorkspaceSettings } from "./repository-facts.ts";

/** @hime5 msch.repository-presets.dotnet-style-file */
const STYLE_FILE = ".editorconfig";

const isBuilt = hasExtension([".sln", ".slnx", ".csproj"]);

export const dotnetStyle = ({
  files,
}: Pick<WorkspaceSettings, "files">): ReturnType<typeof definePreset> => {
  const built = pipe(files, Arr.filter(isBuilt));
  const isRead = (file: string): boolean => {
    const isBelow = isInside(parent(file));
    return pipe(built, Arr.some(isBelow));
  };
  const styled = pipe(
    files,
    Arr.filter((file) => baseName(file) === STYLE_FILE),
    Arr.filter(isRead),
    Arr.map((file) => join("**")(file)),
  );
  return definePreset({
    reason: "C# の書き方は、ビルドと dotnet format が読む .editorconfig に書く",
    except: { "vp-fmt": { bannedFiles: { files: styled } } },
  });
};
