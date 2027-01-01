import { SELF_REPOSITORY, YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { indexFrom } from "@r_masseater/msch-workspace/text-position";
import { parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import sharedActions from "#shared-actions.json" with { type: "json" };

export { ACTION_FILES } from "@r_masseater/msch-vocabulary";

export const isYamlExtension = (extension: string): boolean =>
  Arr.contains(YAML_EXTENSIONS, extension);

export const isWorkflowFile = (name: string): boolean =>
  parent(name) === ".github/workflows" && isYamlExtension(extname(name));

/** @hime5 msch.shared-actions.ref */
export const ACTIONS_REF = sharedActions.ref;

/** @hime5 msch.shared-actions.served-repository-name */
const ACTIONS_REPOSITORY_NAME = "ecosystems";

/** @hime5 msch.shared-actions.served-repository */
export const ACTIONS_REPOSITORY = `${Arr.headNonEmpty(Str.split(SELF_REPOSITORY, "/"))}/${ACTIONS_REPOSITORY_NAME}`;

/** @hime5 msch.shared-actions.repository */
const REPOSITORY = `${ACTIONS_REPOSITORY}/.github`;

export const actionPath = (name: string): string => `${REPOSITORY}/shared-actions/${name}`;

export const workflowPath = (file: string): string => `${REPOSITORY}/workflows/${file}`;

/** @hime5 msch.shared-actions.setup-action */
export const SETUP_ACTION = actionPath("setup");

/** @hime5 msch.shared-actions.verify-action */
export const VERIFY_ACTION = actionPath("verify");

/** @hime5 msch.shared-actions.maintain-workflow-file */
export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

/** @hime5 msch.shared-actions.maintain-workflow */
export const MAINTAIN_WORKFLOW = workflowPath(MAINTAIN_WORKFLOW_FILE);

/** @hime5 msch.shared-actions.kinds */
const KIND_PREFIXES = [`${REPOSITORY}/shared-actions/`, `${REPOSITORY}/workflows/`] as const;

/** @hime5 msch.shared-actions.sha-length */
const SHA_LENGTH = 40;

/** @hime5 msch.shared-actions.start */
const START = 0;

/** @hime5 msch.shared-actions.step */
const STEP = 1;

export const isActionsUse = (value: string): boolean =>
  pipe(
    KIND_PREFIXES,
    Arr.some((prefix) => {
      if (!Str.startsWith(prefix)(value)) {
        return false;
      }
      const rest = Str.slice(prefix.length)(value);
      return Option.exists(Str.indexOf("@")(rest), (at) => at > START);
    }),
  );

export const pinned = (path: string): string => `${path}@${ACTIONS_REF}`;

/** @hime5 msch.shared-actions.cache-workflow */
export const CACHE_WORKFLOW = "cache.yml";

/** @hime5 msch.shared-actions.finished-workflow */
export const FINISHED_WORKFLOW = "finished.yml";

/** @hime5 msch.shared-actions.default-branch-only */
export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

/** @hime5 msch.shared-actions.registry-access */
export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

/** @hime5 msch.shared-actions.cache-workflow-source */
export const CACHE_WORKFLOW_SOURCE = Arr.join(
  [
    "name: cache",
    "",
    "on:",
    "  schedule:",
    '    - cron: "47 * * * *"',
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  caches:",
    `    if: ${DEFAULT_BRANCH_ONLY}`,
    "    permissions:",
    "      actions: write",
    "      contents: read",
    `    uses: ${pinned(MAINTAIN_WORKFLOW)}`,
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    "",
  ],
  "\n",
);

const isLowerHexChar = (ch: string): boolean =>
  (ch >= "0" && ch <= "9") || (ch >= "a" && ch <= "f");

const isLowerHex = (text: string): boolean =>
  text.length === SHA_LENGTH && Arr.every(Arr.fromIterable(text), isLowerHexChar);

const isWhitespace = (char: string): boolean =>
  char === " " || char === "\t" || char === "\n" || char === "\r";

/** @hime5 msch.shared-actions.pinned-span */
interface PinnedSpan {
  readonly useEnd: number;
  readonly refEnd: number;
  readonly ref: string;
}

/** @hime5 msch.shared-actions.prefix-match */
interface PrefixMatch {
  readonly start: number;
  readonly afterPrefix: number;
}

const earliestPrefix = (source: string, cursor: number): Option.Option<PrefixMatch> => {
  const candidates = pipe(
    KIND_PREFIXES,
    Arr.map((prefix) =>
      pipe(
        indexFrom(source, prefix, cursor),
        Option.map((start): PrefixMatch => ({ start, afterPrefix: start + prefix.length })),
      ),
    ),
    Arr.getSomes,
  );
  let best = Option.none<PrefixMatch>();
  for (const candidate of candidates) {
    if (Option.isNone(best) || candidate.start < best.value.start) {
      best = Option.some(candidate);
    }
  }
  return best;
};

const isActionNameChar = (ch: string): boolean => ch !== "@" && !isWhitespace(ch);

const scanPinnedAt = (source: string, afterPrefix: number): Option.Option<PinnedSpan> => {
  let pos = afterPrefix;
  while (Option.exists(Str.charAt(pos)(source), isActionNameChar)) {
    pos += STEP;
  }
  const refStart = pos + "@".length;
  const refEnd = refStart + SHA_LENGTH;
  if (
    pos > afterPrefix &&
    Option.exists(Str.charAt(pos)(source), (ch) => ch === "@") &&
    refEnd <= source.length
  ) {
    const ref = Str.slice(refStart, refEnd)(source);
    if (isLowerHex(ref)) {
      return Option.some({ useEnd: pos, refEnd, ref });
    }
  }
  return Option.none();
};

/** @hime5 msch.shared-actions.span-step */
interface SpanStep {
  readonly span: Option.Option<PinnedSpan>;
  readonly next: number;
}

const nextSpanStep = (source: string, cursor: number): Option.Option<SpanStep> =>
  pipe(
    earliestPrefix(source, cursor),
    Option.map((match): SpanStep => {
      const span = scanPinnedAt(source, match.afterPrefix);
      return {
        span,
        next: Option.match(span, {
          onNone: () => match.afterPrefix,
          onSome: (found) => found.refEnd,
        }),
      };
    }),
  );

const pinnedSpansIn = (source: string): readonly PinnedSpan[] => {
  const spans: PinnedSpan[] = [];
  let cursor = START;
  while (cursor < source.length) {
    const step = nextSpanStep(source, cursor);
    if (Option.isNone(step)) {
      return spans;
    }
    if (Option.isSome(step.value.span)) {
      spans.push(step.value.span.value);
    }
    cursor = step.value.next;
  }
  return spans;
};

export const refsIn = (source: string): readonly string[] =>
  pipe(
    pinnedSpansIn(source),
    Arr.map(({ ref }) => ref),
  );

export const withoutRefs = (source: string): string => {
  const spans = pinnedSpansIn(source);
  if (Arr.isReadonlyArrayEmpty(spans)) {
    return source;
  }
  let result = "";
  let offset = 0;
  for (const span of spans) {
    result += Str.slice(offset, span.useEnd)(source);
    offset = span.refEnd;
  }
  return result + Str.slice(offset)(source);
};
