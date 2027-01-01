import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";
import { exclusiveStatus } from "@r_masseater/oxlint-plugin-decision-preset";
import { Array as Arr } from "effect";

import { mayHoldUiStateIn, showsBrowserIn } from "./browser-ui.ts";
import { mayMisuseConstantIn } from "./constant-roles.ts";
import { maySupportLegacyIn } from "./legacy-support.ts";
import { appliesRegExpIn } from "./regexp-use.ts";
import { mayFallBackSilentlyIn } from "./silent-fallback.ts";

/** @hime5 msch-oxlint.decision-rules.plugin */
const plugin: ReturnType<typeof createDecisionPlugin> = createDecisionPlugin({
  name: "stack",
  rules: [
    exclusiveStatus,
    defineDecisionRule({
      id: "server-state-effect-ui",
      select: showsBrowserIn,
      question:
        "Does this code, running in the browser, fetch, cache or synchronize server data with something other than the Query and Command of Effect UI, such as fetch in an event handler, TanStack Query, SWR or a hand-written cache? Answer no when server data in the browser goes only through Effect UI, when the code runs only on a server, in a Worker or in a command-line tool, when the code is part of plover, the framework that carries Effect UI queries between the Worker and the browser, or when the code handles no server data. A file that a static site built with it, such as a search index that a plain script of that site loads, is part of the site and not server data. Creating an API client such as a better-auth client, which fetches nothing until a query calls it, is not a violation.",
      message: "ブラウザのサーバー状態はEffect UIのQuery・Commandだけで扱う。",
      location: {
        question:
          "Select the code that fetches, caches or synchronizes server data outside Effect UI.",
      },
    }),
    defineDecisionRule({
      id: "ui-state-effect-atom",
      select: mayHoldUiStateIn,
      question:
        "Does this code hold client-side UI state somewhere other than the Model of an Effect UI component, a provider that Effect UI renders or hosts, or an Atom from effect/reactivity, such as in useState, useReducer, React context used as a store, zustand, jotai or redux? Answer no when every piece of client-side UI state lives in one of those three homes, or when the code holds none. An Atom stays an Atom however a view reads it. Creating a query client or configuring a router, which hold no UI state, is not a violation.",
      message: "UI状態はEffect UIのモデルかeffect/reactivityのAtomだけで扱う。",
      location: {
        question:
          "Select the code that holds client-side UI state outside the Model of an Effect UI component, an Effect UI provider and an Atom.",
      },
    }),
    defineDecisionRule({
      id: "read-structure-not-pattern",
      select: appliesRegExpIn,
      question: Arr.join(" ")([
        "Does this production code apply a regular expression to any of these three kinds of input:",
        "(1) structured, grammatical, quoted, or escaped input such as HTML, XML, Markdown, YAML frontmatter, JSON, TOML, TypeScript or JavaScript source, or shell command strings for extraction, stripping, splitting, or replacement instead of using a parser or AST;",
        "(2) file path segments or extensions, URLs or schemes, or ISO date or duration strings where standard APIs or installed libraries such as pathe, @r_masseater/quinvaro, effect/Path, URL, URLPattern, or effect/DateTime apply;",
        "or (3) display strings emitted by our own code, hooks, or scripts being parsed back with a regular expression instead of passing JSON or typed structured data?",
        "Only these three kinds of input count.",
        "Answer no when no regular expression in the code is applied to them, for example when its regular expressions only convert the case of identifiers or match words, characters, or whitespace in plain text.",
        "Also answer no when every regular expression applied to them falls within one of the four allowed boundaries:",
        "(a) an external specification or API that explicitly requires a regular expression, such as hook matcher patterns, search tool inputs, or test expectation patterns;",
        String.raw`(b) Unicode character property checks such as \p{Script=Han} or single whitespace-run normalization such as \s+ with the u flag that are not mixed with structural extraction;`,
        "(c) minimal terminal token patterns in a lexer or scanner for a custom format without a dedicated parser, where nesting and context are handled by the parser over the token stream;",
        "or (d) a boundary schema constraint passed to Schema.isPattern as a single ^...$ token with the u flag for an unstructured identifier such as a slug, fixed-length hex string, or UUID.",
      ]),
      message:
        "構造や文法、型がある対象や自前出力の読み戻しに正規表現を使わず、公式リーダーやパーサー、標準API、構造化データで扱う。",
      location: {
        question:
          "Select the code that applies a regular expression to structured input, paths, URLs, ISO dates, or self-emitted display strings.",
      },
    }),
    defineDecisionRule({
      id: "no-silent-fallback",
      select: mayFallBackSilentlyIn,
      question: Arr.join(" ")([
        "Does this code turn a failure into a normal empty value, such as an empty array, an empty object, an empty string, false or Option.none(), so that nobody can tell broken from absent?",
        "Count only failures of these operations: reading or writing a file, running a process, calling a network or RPC service, and decoding saved data, a configuration file, a response or a build output with a Schema.",
        "Two forms are typical: Effect.try, Effect.tryPromise or Effect.mapError turns every exception into one error, and a later recovery answers that error with an empty value; or Schema.decodeUnknownOption or Schema.decodeOption followed by Option.getOrElse answers text that is corrupt or does not match its Schema like text that is not there.",
        "Answer no when only a reason that means absence, such as NotFound or a 404 status, is answered with the empty value and the other failures still fail or are logged.",
        "Answer no when the empty value stands for an optional field that is missing from data that did decode.",
        "Answer no when the decode only asks whether a value has a shape, such as matching a node of a syntax tree, narrowing a value of unknown type to one of several forms, or a predicate.",
        "Answer no when the code releases a resource, as in a finalizer or the release function of Effect.acquireRelease, and when the failure is logged, reported or returned to the caller.",
      ]),
      message:
        "失敗を空の値に置き換えると、壊れたものと無いものの区別がつかない。未存在だけを選んで回復し、ほかの失敗は上へ返すか記録する。",
      location: {
        question: "Select the code that answers the failure with an empty value.",
      },
    }),
    defineDecisionRule({
      id: "no-legacy-support",
      select: maySupportLegacyIn,
      question: Arr.join(" ")([
        "Does this code keep working with an old form of something that this project itself owns, such as its cache, its stored data, its settings or its own API?",
        "Count these forms: reading an old format when the new one does not match, converting old data when it is accessed, a list of retired names, keys or settings to delete or skip, and accepting a deprecated alias beside the current name.",
        "Answer no when the old form belongs to somebody else, such as an external protocol, a specification, a service, a runtime, or the output of a package, which this project cannot change.",
        "Answer no when the code checks that other code no longer uses something deprecated, and when it redirects public URLs that were moved or removed.",
        "Answer no when the code defines or applies database migrations, and when old only names the earlier of two values, such as the version before a change or the text an edit replaces.",
      ]),
      message:
        "自分が管理するデータや設定の旧形式を、恒久コードで受け入れ続けない。変更するときに保存済みの側を一括で変換か削除し、互換の分岐や廃止した名前の一覧を消す。",
      location: {
        question: "Select the code that reads, converts, lists or accepts the old form.",
      },
    }),
    defineDecisionRule({
      id: "concept-value-misuse",
      target: "file",
      letTheModelReadTheWholeFile: true,
      select: mayMisuseConstantIn,
      question: Arr.join(" ")([
        "Does this file use one named number constant for two unrelated meanings only because the number is the same, for example a limit of 1 shard that is also the index in parts[SHARD_LIMIT] or the step in index + SHARD_LIMIT?",
        "Judge how each constant is used, not how it is named: a name that only reads the number aloud, such as ONE or NEXT, is checked elsewhere and is not a reason to answer yes.",
        "Answer no when every use of each constant is about the same thing, such as comparing a length with MAX_BYTES and cutting the text at MAX_BYTES, or skipping the length of a prefix after finding it.",
      ]),
      message:
        "値が同じだけの別の意味に定数を使い回さない。片方の意味が変わると、もう片方も一緒に変わる。意味ごとに定数を分ける。",
      location: {
        question: "Select the line that uses a constant for a meaning unrelated to its other uses.",
      },
    }),
  ],
});

export default plugin;
