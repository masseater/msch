import type { PackageJsonFields } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Boolean as Bool, Option, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 msch.platforms.runners GitHub-hosted runner image used for each operating system a release builds or checks on. */
const RUNNERS = {
  linux: "ubuntu-latest",
  windows: "windows-latest",
  macos: "macos-latest",
} as const satisfies Readonly<Record<string, string>>;

type Os = keyof typeof RUNNERS;

/** @hime5 msch.platforms.node-platforms Maps Node.js process.platform names to the operating system families of the runners. */
const NODE_PLATFORMS: Readonly<Record<string, Os>> = {
  linux: "linux",
  win32: "windows",
  darwin: "macos",
};

/** @hime5 msch.platforms.build-prefix Task name prefix whose suffix names an operating system a release builds on. */
const BUILD = "release:";

/** @hime5 msch.platforms.check-prefix Task name prefix whose suffix names an operating system a release is checked on. */
const CHECK = "release:check:";

/** @hime5 msch.platforms.libc Maps the ABI part of a Rust target triple to the libc name npm matches against. */
const LIBC: Readonly<Record<string, string>> = { gnu: "glibc", musl: "musl" };

/** @hime5 msch.platforms.cpu-index Position of the CPU architecture in a dash-separated native target. */
const CPU_INDEX = 1;

/** @hime5 msch.platforms.abi-index Position of the C library ABI in a dash-separated native target. */
const ABI_INDEX = 2;

/** @internal */
export interface Runner {
  readonly os: string;
  readonly runner: string;
}

/** @internal */
export interface NativeTarget {
  readonly target: string;
  readonly runner: string;
}

/** @hime5 msch.platforms.systems Operating systems that have a runner, in a fixed order. */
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

/** @internal */
export interface NativePackage {
  readonly name: string;
  readonly version: string;
  readonly binary: string;
  readonly target: string;
  readonly executable?: boolean | undefined;
}

/** @hime5 msch.platforms.windows-target Start of the targets built for Windows, whose executables need an .exe ending. */
const WINDOWS_TARGET = "win32-";

const libcOf = (parts: readonly string[]): Readonly<Record<string, readonly string[]>> =>
  pipe(
    Arr.get(parts, ABI_INDEX),
    Option.flatMap((abi) => Rec.get(LIBC, abi)),
    Option.match({ onNone: () => ({}), onSome: (libc) => ({ libc: [libc] }) }),
  );

/** @internal */
export const nativeFileOf = ({ binary, target, executable }: NativePackage): string => {
  if (executable !== true) {
    return `${binary}.${target}.node`;
  }
  if (Str.startsWith(WINDOWS_TARGET)(target)) {
    return `${binary}.${target}.exe`;
  }
  return `${binary}.${target}`;
};

const entryOf = (native: NativePackage, file: string): PackageJsonFields => {
  if (native.executable === true) {
    return {};
  }
  return { main: file };
};

/** @internal */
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

/** @internal */
export const nativeReadme = ({ name, target, executable }: NativePackage): string => {
  const kind = Bool.match(executable === true, {
    onTrue: () => "executable",
    onFalse: () => "native addon",
  });
  return `# ${name}-${target}\n\nThe prebuilt ${target} ${kind} of [${name}](https://www.npmjs.com/package/${name}). Install ${name} instead; npm picks this package for your platform.\n`;
};
