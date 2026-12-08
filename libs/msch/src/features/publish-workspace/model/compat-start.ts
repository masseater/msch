import { mustSucceed } from "@r_masseater/node-repo/github-workflow";

/**
 * Regular expression source matching the Node.js error codes and syntax errors that mean a module
 * could not be loaded.
 * @hime5 msch.compat-start.not-loaded
 */
const NOT_LOADED = String.raw`ERR_(MODULE_NOT_FOUND|PACKAGE_|INVALID_PACKAGE|UNKNOWN_FILE|UNSUPPORTED_DIR|REQUIRE_ESM)|SyntaxError`;

/**
 * Regular expression literal that flags stderr from a module that failed to load.
 * @internal
 * @hime5 msch.compat-start.load-failure
 */
export const LOAD_FAILURE = `/${NOT_LOADED}/u`;

/**
 * Regular expression literal that flags stderr from a program that failed to load or threw with a
 * stack trace.
 * @internal
 * @hime5 msch.compat-start.crash
 */
export const CRASH = String.raw`/${NOT_LOADED}|\n\s+at\s.+:\d+:\d+/u`;

/**
 * Argument lists a packaged bin is started with to prove it loads, one asking for help and one
 * passing an unknown flag.
 * @internal
 * @hime5 msch.compat-start.bin-arguments
 */
export const BIN_ARGUMENTS: readonly (readonly string[])[] = [
  ["--help"],
  ["--compat-unknown-flag"],
];

/**
 * Writes an inline module that reruns its own arguments in a child process and exits with failure
 * when the child's stderr matches the given pattern.
 */
const spawnChecked = (failure: string): string =>
  `import { spawnSync } from "node:child_process"; const { stderr } = spawnSync(process.execPath, process.argv.slice(1), { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 60000 }); if (${failure}.test(stderr)) { process.stderr.write(stderr); process.exit(1); }`;

/**
 * Runtime, working directory, failure pattern and arguments for one smoke start of a packaged
 * program.
 * @internal
 */
export interface Started {
  readonly runtime: string;
  readonly consumer: string;
  readonly failure: string;
  readonly args: readonly string[];
}

/**
 * Runs a program in a consumer directory and fails when its stderr shows a load failure or crash.
 * @internal
 */
export const loadsCleanly = ({
  runtime,
  consumer,
  failure,
  args,
}: Started): ReturnType<typeof mustSucceed> =>
  mustSucceed({
    command: runtime,
    args: ["--input-type=module", "-e", spawnChecked(failure), "--", ...args],
    cwd: consumer,
  });
