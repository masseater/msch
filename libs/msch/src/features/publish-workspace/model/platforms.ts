import type { PackageJsonFields } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Boolean as Bool, Option, Record as Rec, String as Str, pipe } from "effect";

/**
 * GitHub-hosted runner image used for each operating system a release builds or checks on.
 * @hime5 msch.platforms.runners
 */
const RUNNERS = {
  linux: "ubuntu-latest",
  windows: "windows-latest",
  macos: "macos-latest",
} as const satisfies Readonly<Record<string, string>>;

/** Operating system families that have a release runner. */
type Os = keyof typeof RUNNERS;

/**
 * Maps Node.js process.platform names to the operating system families of the runners.
 * @hime5 msch.platforms.node-platforms
 */
const NODE_PLATFORMS: Readonly<Record<string, Os>> = {
  linux: "linux",
  win32: "windows",
  darwin: "macos",
};

/**
 * Task name prefix whose suffix names an operating system a release builds on.
 * @hime5 msch.platforms.build-prefix
 */
const BUILD = "release:";

/**
 * Task name prefix whose suffix names an operating system a release is checked on.
 * @hime5 msch.platforms.check-prefix
 */
const CHECK = "release:check:";

/**
 * Maps the ABI part of a Rust target triple to the libc name npm matches against.
 * @hime5 msch.platforms.libc
 */
const LIBC: Readonly<Record<string, string>> = { gnu: "glibc", musl: "musl" };

/**
 * Position of the CPU architecture in a dash-separated native target.
 * @hime5 msch.platforms.cpu-index
 */
const CPU_INDEX = 1;

/**
 * Position of the C library ABI in a dash-separated native target.
 * @hime5 msch.platforms.abi-index
 */
const ABI_INDEX = 2;

/**
 * Operating system and GitHub runner image of one release job.
 * @internal
 */
export interface Runner {
  readonly os: string;
  readonly runner: string;
}

/**
 * Native target and the runner image that builds it.
 * @internal
 */
export interface NativeTarget {
  readonly target: string;
  readonly runner: string;
}

/**
 * Operating systems that have a runner, in a fixed order.
 * @hime5 msch.platforms.systems
 */
const systems = Rec.keys(RUNNERS);

/** Picks the runners whose operating system has a task under the given prefix. */
const runnersFor = (tasks: readonly string[], prefix: string): readonly Runner[] =>
  pipe(
    systems,
    Arr.filter((os) => Arr.contains(tasks, `${prefix}${os}`)),
    Arr.map((os): Runner => ({ os, runner: RUNNERS[os] })),
  );

/**
 * Runners on which a workspace's release tasks build it.
 * @internal
 */
export const buildsOf = (tasks: readonly string[]): readonly Runner[] => runnersFor(tasks, BUILD);

/**
 * Runners on which a workspace's release check tasks verify it.
 * @internal
 */
export const checksOf = (tasks: readonly string[]): readonly Runner[] => runnersFor(tasks, CHECK);

/**
 * Pairs each native target with the runner of its operating system, dropping targets of unknown
 * platforms.
 * @internal
 */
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

/**
 * Package name, version, binary stem and target of one prebuilt per-platform package, and whether
 * it holds a program rather than an addon.
 * @internal
 */
export interface NativePackage {
  readonly name: string;
  readonly version: string;
  readonly binary: string;
  readonly target: string;
  readonly executable?: boolean | undefined;
}

/**
 * Start of the targets built for Windows, whose executables need an .exe ending.
 * @hime5 msch.platforms.windows-target
 */
const WINDOWS_TARGET = "win32-";

/** Gives the npm libc field for a target that names its C library, and nothing otherwise. */
const libcOf = (parts: readonly string[]): Readonly<Record<string, readonly string[]>> =>
  pipe(
    Arr.get(parts, ABI_INDEX),
    Option.flatMap((abi) => Rec.get(LIBC, abi)),
    Option.match({ onNone: () => ({}), onSome: (libc) => ({ libc: [libc] }) }),
  );

/**
 * File name of the prebuilt addon or executable a per-platform package ships.
 * @internal
 */
export const nativeFileOf = ({ binary, target, executable }: NativePackage): string => {
  if (executable !== true) {
    return `${binary}.${target}.node`;
  }
  if (Str.startsWith(WINDOWS_TARGET)(target)) {
    return `${binary}.${target}.exe`;
  }
  return `${binary}.${target}`;
};

/** Makes the addon file the package entry point, while an executable package has none. */
const entryOf = (native: NativePackage, file: string): PackageJsonFields => {
  if (native.executable === true) {
    return {};
  }
  return { main: file };
};

/**
 * Writes the package.json fields of a per-platform package so npm installs it only on matching os,
 * cpu and libc.
 * @internal
 */
export const nativeFields = (native: NativePackage): PackageJsonFields => {
  const parts = Str.split(native.target, "-");
  const file = nativeFileOf(native);
  return {
    name: `${native.name}-${native.target}`,
    version: native.version,
    os: Option.toArray(Arr.head(parts)),
    cpu: Option.toArray(Arr.get(parts, CPU_INDEX)),
    ...libcOf(parts),
    ...entryOf(native, file),
    files: [file],
  };
};

/**
 * README of a per-platform package telling readers to install the main package instead.
 * @internal
 */
export const nativeReadme = ({ name, target, executable }: NativePackage): string => {
  const kind = Bool.match(executable === true, {
    onTrue: () => "executable",
    onFalse: () => "native addon",
  });
  return `# ${name}-${target}\n\nThe prebuilt ${target} ${kind} of [${name}](https://www.npmjs.com/package/${name}). Install ${name} instead; npm picks this package for your platform.\n`;
};
