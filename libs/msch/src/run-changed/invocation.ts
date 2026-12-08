/** @hime5 msch.invocation.invocation */
export interface Invocation {
  readonly batchSources: number;
  readonly command: readonly [string, ...string[]];
}
