import type { writePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Boolean as Bool, Option, pipe, Record as Rec, String as Str } from "effect";

type PackageJsonFields = Parameters<typeof writePackageJson>[1];

/** @hime5 msch.platforms.libc */
const LIBC: Readonly<Record<string, string>> = { gnu: "glibc", musl: "musl" };

/** @hime5 msch.platforms.cpu-index */
const CPU_INDEX = 1;

/** @hime5 msch.platforms.abi-index */
const ABI_INDEX = 2;

/**
 * @hime5 msch.platforms.native-package
 * @internal
 */
export interface NativePackage {
  readonly name: string;
  readonly version: string;
  readonly binary: string;
  readonly target: string;
  readonly executable?: boolean | undefined;
}

/** @hime5 msch.platforms.windows-target */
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

/** @internal */
export const nativeName = (name: string, target: string): string => `${name}-${target}`;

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
    name: nativeName(native.name, native.target),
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
  return `# ${nativeName(name, target)}\n\nThe prebuilt ${target} ${kind} of [${name}](https://www.npmjs.com/package/${name}). Install ${name} instead; npm picks this package for your platform.\n\n## Core Concepts\n\n- **Prebuilt ${kind}**: the compiled part of ${name} for one platform. It has no API of its own.\n`;
};
