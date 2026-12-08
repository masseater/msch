/** One command run over changed files and how many source files it covers. */
export interface Invocation {
  readonly batchSources: number;
  readonly command: readonly [string, ...string[]];
}
