/** @hime5 msch.invocation.invocation */
export interface Invocation {
  readonly command: readonly [string, ...string[]];
  readonly runtime: string;
}
