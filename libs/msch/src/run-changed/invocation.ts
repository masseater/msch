/** @hime5 msch.run-changed.command-invocation */
export interface Invocation {
  readonly command: readonly [string, ...string[]];
  readonly runtime: string;
}
