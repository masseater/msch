import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 msch.first-lines.detail-lines */
const DETAIL_LINES = 3;

export const firstLines = (detail: string): string =>
  pipe(Str.split(detail, "\n"), Arr.filter(Str.isNonEmpty), Arr.take(DETAIL_LINES), Arr.join(" "));
