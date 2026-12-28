import { launchesIn, shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { shellStatements } from "#/literal-strings/index.ts";

type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.banned-sources.command-match */
export interface CommandMatch {
  readonly index: number;
  readonly command: string;
}

/** @hime5 msch.banned-sources.matcher */
export interface BannedMatcher {
  readonly isBannedProgram: (program: string) => boolean;
  readonly bannedLaunch: (launch: Launch) => Option.Option<string>;
  readonly isBannedAction: (uses: string) => boolean;
  readonly isBannedToolName: (tool: string) => boolean;
}

/** @hime5 msch.banned-matchers.start */
const START = 0;

/** @hime5 msch.banned-matchers.next */
const NEXT = 1;

/** @hime5 msch.banned-matchers.placeholder */
const PLACEHOLDER = "_";

/** @hime5 msch.banned-matchers.comment */
const HASH = "#";

export const placeholderWordsOf = <Item>(
  items: readonly Item[],
  readItem: (item: Item) => Option.Option<string>,
): Option.Option<readonly string[]> => {
  const decoded = pipe(items, Arr.map(readItem));
  if (!pipe(decoded, Arr.some(Option.isSome))) {
    return Option.none();
  }
  return Option.some(
    pipe(
      decoded,
      Arr.map((entry) => Option.getOrElse(entry, () => PLACEHOLDER)),
    ),
  );
};

export const launchMatchesAt = (
  text: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) =>
      pipe(
        matcher.bannedLaunch(launch),
        Option.map((command): CommandMatch => ({ index, command })),
        Option.toArray,
      ),
    ),
  );

export const argvMatchesAt = (
  words: readonly string[],
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const first = Arr.head(words);
  if (Option.isNone(first)) {
    return [];
  }
  const command = pipe(words, Arr.map(shellQuoteWord), Arr.join(" "));
  const found = launchMatchesAt(command, index, matcher);
  if (Arr.isReadonlyArrayNonEmpty(found)) {
    return found;
  }
  if (matcher.isBannedProgram(first.value)) {
    return [{ index, command: first.value }];
  }
  return [];
};

export const commandValueMatches = (
  value: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (matcher.isBannedProgram(value)) {
    return [{ index, command: value }];
  }
  return launchMatchesAt(value, index, matcher);
};

export const shellLaunchMatches = (
  source: string,
  base: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    shellStatements(source),
    Arr.flatMap(({ pos, text: slice }) =>
      pipe(
        launchesIn(slice),
        Arr.flatMap((launch) =>
          pipe(
            matcher.bannedLaunch(launch),
            Option.map((command): CommandMatch => ({ index: base + pos, command })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );

const isMultiTokenShellItem = (text: string): boolean => {
  if (shellStatements(text).length > NEXT) {
    return true;
  }
  const launches = launchesIn(text);
  if (launches.length > NEXT) {
    return true;
  }
  return Option.exists(
    Arr.head(launches),
    ({ words, redirects }) => words.length > NEXT || Arr.isReadonlyArrayNonEmpty(redirects),
  );
};

export const scalarRunArrayMatches = (
  entries: readonly { readonly text: string; readonly index: number }[],
  seqAt: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const asArgv = argvMatchesAt(
    pipe(
      entries,
      Arr.map(({ text }) => text),
    ),
    seqAt,
    matcher,
  );
  if (Arr.isReadonlyArrayNonEmpty(asArgv)) {
    return asArgv;
  }
  const scriptList = Option.exists(Arr.head(entries), ({ text }) => isMultiTokenShellItem(text));
  const candidates = Option.match(Option.liftPredicate(scriptList, Boolean), {
    onNone: () =>
      pipe(
        entries,
        Arr.filter(({ text }) => isMultiTokenShellItem(text)),
      ),
    onSome: () => entries,
  });
  return pipe(
    candidates,
    Arr.flatMap(({ text, index }) => shellLaunchMatches(text, index, matcher)),
  );
};

export const toolVersionsMatches = (
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const found: CommandMatch[] = [];
  let offset = START;
  for (const line of Str.split("\n")(source)) {
    const trimmed = Str.trim(line);
    if (Str.isNonEmpty(trimmed) && !Str.startsWith(HASH)(trimmed)) {
      const tool = pipe(
        launchesIn(trimmed),
        Arr.head,
        Option.flatMap(({ words }) => Arr.head(words)),
        Option.filter(matcher.isBannedToolName),
      );
      if (Option.isSome(tool)) {
        found.push({ index: offset, command: tool.value });
      }
    }
    offset += line.length + NEXT;
  }
  return found;
};
