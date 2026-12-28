import {
  commandWordsOf,
  heredocBodiesOfCommand,
  launchesIn,
  nestedShellScriptsOfWords,
  parseNormalizedShellSafely,
} from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, pipe } from "effect";
import { forEachChild } from "unbash";
import type { Command, SyntaxNode as ShellNode } from "unbash";

import { shellStatements } from "#/literal-strings/index.ts";

/** @hime5 msch.banned-heredocs.match */
interface HeredocMatch {
  readonly index: number;
  readonly command: string;
}

/** @hime5 msch.banned-heredocs.matcher */
interface HeredocMatcher {
  readonly bannedLaunch: (launch: ReturnType<typeof launchesIn>[number]) => Option.Option<string>;
}

/** @hime5 msch.banned-heredocs.context */
interface HeredocContext {
  readonly mapOffset: (lfOffset: number) => number;
  readonly anchor: Option.Option<number>;
  readonly seen: ReadonlySet<string>;
  readonly matcher: HeredocMatcher;
}

const directMatches = (
  text: string,
  index: number,
  matcher: HeredocMatcher,
): readonly HeredocMatch[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) =>
      pipe(
        matcher.bannedLaunch(launch),
        Option.map((command): HeredocMatch => ({ index, command })),
        Option.toArray,
      ),
    ),
  );

const bodyLaunchMatches = (
  bodyText: string,
  bodyMapOffset: (lfOffset: number) => number,
  context: HeredocContext,
): readonly HeredocMatch[] => {
  if (Option.isSome(context.anchor)) {
    return directMatches(bodyText, context.anchor.value, context.matcher);
  }
  return pipe(
    shellStatements(bodyText),
    Arr.flatMap(({ pos, text }) => directMatches(text, bodyMapOffset(pos), context.matcher)),
  );
};

const scanHeredocBodies = (
  command: Command,
  context: HeredocContext,
  scan: (text: string, next: HeredocContext) => readonly HeredocMatch[],
): readonly HeredocMatch[] =>
  pipe(
    heredocBodiesOfCommand(command),
    Arr.filter(({ text }) => !context.seen.has(text)),
    Arr.flatMap(({ pos, text }) => {
      const bodyMapOffset = (lfOffset: number): number => context.mapOffset(pos + lfOffset);
      const nextContext: HeredocContext = {
        ...context,
        mapOffset: bodyMapOffset,
        seen: new Set([...context.seen, text]),
      };
      return [...bodyLaunchMatches(text, bodyMapOffset, context), ...scan(text, nextContext)];
    }),
  );

const scanNestedScripts = (
  command: Command,
  context: HeredocContext,
  scan: (text: string, next: HeredocContext) => readonly HeredocMatch[],
): readonly HeredocMatch[] => {
  const scriptAnchor = Option.getOrElse(context.anchor, () => context.mapOffset(command.pos));
  return pipe(
    nestedShellScriptsOfWords(commandWordsOf(command)),
    Arr.filter((script) => !context.seen.has(script)),
    Arr.flatMap((script) =>
      scan(script, {
        ...context,
        anchor: Option.some(scriptAnchor),
        seen: new Set([...context.seen, script]),
      }),
    ),
  );
};

const scanHeredocsIn = (text: string, context: HeredocContext): readonly HeredocMatch[] => {
  const parsed = parseNormalizedShellSafely(text);
  if (Option.isNone(parsed)) {
    return [];
  }
  const { script, toOriginalOffset } = parsed.value;
  const nextContext: HeredocContext = {
    ...context,
    mapOffset: (lfOffset) => context.mapOffset(toOriginalOffset(lfOffset)),
  };
  const found: HeredocMatch[] = [];
  const visit = (node: ShellNode): void => {
    if (node.type === "Command") {
      found.push(
        ...scanHeredocBodies(node, nextContext, scanHeredocsIn),
        ...scanNestedScripts(node, nextContext, scanHeredocsIn),
      );
    }
    forEachChild(node, visit);
  };
  visit(script);
  return found;
};

export const anchoredHeredocMatches = (
  text: string,
  anchor: number,
  matcher: HeredocMatcher,
): readonly HeredocMatch[] =>
  scanHeredocsIn(text, {
    mapOffset: () => anchor,
    anchor: Option.some(anchor),
    seen: new Set([text]),
    matcher,
  });

export const rawHeredocMatches = (
  text: string,
  base: number,
  matcher: HeredocMatcher,
): readonly HeredocMatch[] =>
  scanHeredocsIn(text, {
    mapOffset: (offset) => base + offset,
    anchor: Option.none(),
    seen: new Set([text]),
    matcher,
  });
