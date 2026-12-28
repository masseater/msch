import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { Array as Arr, String as Str, pipe } from "effect";
import { minimatch } from "minimatch";

import type { Dependency } from "./declared-dependencies.ts";
import type { AllowedDependencies, DependencyRules } from "./settings.ts";

/** @hime5 msch.remotion-videos.remotion */
const REMOTION: readonly string[] = ["remotion", "@remotion/*"];

/** @hime5 msch.remotion-videos.drawn-with */
const DRAWN_WITH: readonly string[] = [
  "react",
  "react-dom",
  "@effect/atom-react",
  "tailwindcss",
  "@tailwindcss/*",
];

/** @hime5 msch.remotion-videos.reason */
const REASON = "Remotion draws a video only from React components";

/** @hime5 msch.remotion-videos.root */
const ROOT = ".";

/** @hime5 msch.remotion-videos.manifest-ending */
const MANIFEST_ENDING = `/${PACKAGE_JSON_FILE}`;

const isRemotion = ({ name }: Dependency): boolean =>
  pipe(
    REMOTION,
    Arr.some((glob) => minimatch(name, glob)),
  );

const workspaceOf = ({ manifest }: Dependency): string => {
  if (manifest === PACKAGE_JSON_FILE) {
    return ROOT;
  }
  return Str.replace(MANIFEST_ENDING, "")(manifest);
};

const videosIn = (dependencies: readonly Dependency[]): AllowedDependencies => ({
  workspaces: pipe(dependencies, Arr.filter(isRemotion), Arr.map(workspaceOf), Arr.dedupe),
  dependencies: DRAWN_WITH,
});

/** @internal */
export const withRemotionVideos = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): DependencyRules => ({
  ...rules,
  allowed: { ...rules.allowed, [REASON]: videosIn(dependencies) },
});
