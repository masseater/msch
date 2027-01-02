import { Array as Arr, Option, pipe, Record as Rec, String as Str } from "effect";

/** @hime5 msch.runners.runners */
const RUNNERS = {
  linux: "ubuntu-latest",
  windows: "windows-latest",
  macos: "macos-latest",
} as const satisfies Readonly<Record<string, string>>;

type Os = keyof typeof RUNNERS;

/** @hime5 msch.runners.node-platforms */
const NODE_PLATFORMS: Readonly<Record<string, Os>> = {
  linux: "linux",
  win32: "windows",
  darwin: "macos",
};

/** @hime5 msch.runners.build-prefix */
const BUILD = "release:";

/** @hime5 msch.runners.check-prefix */
const CHECK = "release:check:";

/**
 * @hime5 msch.runners.runner
 * @internal
 */
export interface Runner {
  readonly os: string;
  readonly runner: string;
}

/**
 * @hime5 msch.runners.native-target
 * @internal
 */
export interface NativeTarget {
  readonly target: string;
  readonly runner: string;
}

const systems = Rec.keys(RUNNERS);

const runnersFor = (tasks: readonly string[], prefix: string): readonly Runner[] =>
  pipe(
    systems,
    Arr.filter((os) => Arr.contains(tasks, `${prefix}${os}`)),
    Arr.map((os): Runner => ({ os, runner: RUNNERS[os] })),
  );

/** @internal */
export const buildsOf = (tasks: readonly string[]): readonly Runner[] => runnersFor(tasks, BUILD);

/** @internal */
export const checksOf = (tasks: readonly string[]): readonly Runner[] => runnersFor(tasks, CHECK);

/** @internal */
export const nativeTargetsOf = (targets: readonly string[]): readonly NativeTarget[] =>
  pipe(
    targets,
    Arr.flatMap((target) =>
      pipe(
        Arr.head(Str.split(target, "-")),
        Option.flatMap((platform) => Rec.get(NODE_PLATFORMS, platform)),
        Option.map((os): NativeTarget => ({ target, runner: RUNNERS[os] })),
        Option.toArray,
      ),
    ),
  );
