import { Array as Arr, pipe } from "effect";
import { minimatch } from "minimatch";

import { workspaceOf } from "./declared-dependencies.ts";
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

const isRemotion = ({ name }: Dependency): boolean =>
  pipe(
    REMOTION,
    Arr.some((glob) => minimatch(name, glob)),
  );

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
