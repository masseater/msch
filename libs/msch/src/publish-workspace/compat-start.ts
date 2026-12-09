import { mustSucceed } from "@r_masseater/node-repo/github-workflow";

/** @hime5 msch.compat-start.not-loaded */
const NOT_LOADED = String.raw`ERR_(MODULE_NOT_FOUND|PACKAGE_|INVALID_PACKAGE|UNKNOWN_FILE|UNSUPPORTED_DIR|REQUIRE_ESM)|SyntaxError`;

/**
 * @hime5 msch.compat-start.load-failure
 * @internal
 */
export const LOAD_FAILURE = `/${NOT_LOADED}/u`;

/**
 * @hime5 msch.compat-start.crash
 * @internal
 */
export const CRASH = String.raw`/${NOT_LOADED}|\n\s+at\s.+:\d+:\d+/u`;

/**
 * @hime5 msch.compat-start.bin-arguments
 * @internal
 */
export const BIN_ARGUMENTS: readonly (readonly string[])[] = [
  ["--help"],
  ["--compat-unknown-flag"],
];

const spawnChecked = (failure: string): string =>
  `import { spawnSync } from "node:child_process"; const { stderr } = spawnSync(process.execPath, process.argv.slice(1), { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 60000 }); if (${failure}.test(stderr)) { process.stderr.write(stderr); process.exit(1); }`;

/**
 * @hime5 msch.compat-start.started
 * @internal
 */
export interface Started {
  readonly runtime: string;
  readonly consumer: string;
  readonly failure: string;
  readonly args: readonly string[];
}

/** @internal */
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
