import { Hash } from "effect";

/** @hime5 msch.stable-shards.first-index */
const FIRST_INDEX = 1;

/** @hime5 msch.stable-shards.shard */
export interface Shard {
  readonly index: number;
  readonly count: number;
}

export const isInShard = ({ index, count }: Shard, file: string): boolean =>
  (Math.abs(Hash.string(file)) % count) + FIRST_INDEX === index;
