import { launchesIn, shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { shellStatements } from "#/literal-strings/index.ts";

import { anchoredHeredocMatches, rawHeredocMatches } from "./banned-heredocs.ts";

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

/** @hime5 msch.banned-matchers.alone */
const ALONE = 1;

/** @hime5 msch.banned-matchers.step */
const STEP = 1;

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
): readonly CommandMatch[] => [
  ...pipe(
    launchesIn(text),
    Arr.flatMap((launch) =>
      pipe(
        matcher.bannedLaunch(launch),
        Option.map((command): CommandMatch => ({ index, command })),
        Option.toArray,
      ),
    ),
  ),
  ...anchoredHeredocMatches(text, index, matcher),
];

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

const statementLaunchMatches = (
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

export const shellLaunchMatches = (
  source: string,
  base: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => [
  ...statementLaunchMatches(source, base, matcher),
  ...anchoredHeredocMatches(source, base, matcher),
];

export const rawShellMatches = (
  source: string,
  base: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => [
  ...statementLaunchMatches(source, base, matcher),
  ...rawHeredocMatches(source, base, matcher),
];

/** @hime5 msch.banned-matchers.run-array-item */
export type RunArrayItem =
  | { readonly kind: "scalar"; readonly text: string; readonly index: number }
  | { readonly kind: "other"; readonly matches: readonly CommandMatch[] };

const isSingleBareCommandWord = (text: string): boolean => {
  if (shellStatements(text).length !== ALONE) {
    return false;
  }
  const launches = launchesIn(text);
  if (launches.length !== ALONE) {
    return false;
  }
  return Option.exists(
    Arr.head(launches),
    ({ words, redirects }) => words.length === ALONE && Arr.isReadonlyArrayEmpty(redirects),
  );
};

const isMultiTokenShellItem = (text: string): boolean =>
  !isSingleBareCommandWord(text) && Arr.isReadonlyArrayNonEmpty(launchesIn(text));

const scriptItemMatches = (
  entry: { readonly text: string; readonly index: number },
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const found = shellLaunchMatches(entry.text, entry.index, matcher);
  if (Arr.isReadonlyArrayNonEmpty(found)) {
    return found;
  }
  if (!isSingleBareCommandWord(entry.text)) {
    return [];
  }
  const isBanned = Option.exists(Arr.head(launchesIn(entry.text)), ({ program }) =>
    matcher.isBannedProgram(program),
  );
  if (isBanned) {
    return [{ index: entry.index, command: Str.trim(entry.text) }];
  }
  return [];
};

const runArrayArgvMatches = (
  items: readonly RunArrayItem[],
  seqAt: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const words = placeholderWordsOf(items, (item) => {
    if (item.kind === "scalar") {
      return Option.some(item.text);
    }
    return Option.none();
  });
  return Option.match(words, {
    onNone: (): readonly CommandMatch[] => [],
    onSome: (list) => argvMatchesAt(list, seqAt, matcher),
  });
};

export const runArrayMatches = (
  items: readonly RunArrayItem[],
  seqAt: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const otherMatches = pipe(
    items,
    Arr.flatMap((item): readonly CommandMatch[] => {
      if (item.kind === "other") {
        return item.matches;
      }
      return [];
    }),
  );
  const asArgv = runArrayArgvMatches(items, seqAt, matcher);
  if (Arr.isReadonlyArrayNonEmpty(asArgv)) {
    return [...asArgv, ...otherMatches];
  }
  const scalars = pipe(
    items,
    Arr.filter(
      (item): item is Extract<RunArrayItem, { readonly kind: "scalar" }> => item.kind === "scalar",
    ),
  );
  const isScriptList =
    scalars.length < items.length ||
    !Option.exists(Arr.head(scalars), ({ text }) => isSingleBareCommandWord(text));
  if (isScriptList) {
    return [
      ...pipe(
        scalars,
        Arr.flatMap((entry) => scriptItemMatches(entry, matcher)),
      ),
      ...otherMatches,
    ];
  }
  return pipe(
    scalars,
    Arr.filter(({ text }) => isMultiTokenShellItem(text)),
    Arr.flatMap((entry) => shellLaunchMatches(entry.text, entry.index, matcher)),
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
    offset += line.length + STEP;
  }
  return found;
};
