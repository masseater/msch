export interface Invocation {
  readonly batchSources: number;
  readonly command: readonly [string, ...string[]];
}
