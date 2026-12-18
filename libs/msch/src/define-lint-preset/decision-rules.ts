import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";
import type { SelectMatch } from "@r_masseater/oxlint-plugin-decision";
import { Array as Arr } from "effect";

import { appliesRegExpIn } from "./regexp-use.ts";

export default createDecisionPlugin({
  name: "stack",
  rules: [
    defineDecisionRule({
      id: "exclusive-status",
      target: "file",
      question:
        "Does this code represent one piece of state with several boolean flags or optional fields whose combinations can contradict each other, instead of one exclusive status expressed as a discriminated union? Answer no when every state is a single exclusive status, or when the file holds no such state. A violation needs two or more booleans or optional fields that describe the same piece of state; a single boolean value, parameter, return value or field is not a violation, and a union of objects told apart by a status or kind field is already an exclusive status. A constant configuration object whose shape a library fixes, such as an OpenFeature flag definition, holds no state and is not a violation. Fields that each stand on their own, so that every combination of them is valid, such as the optional filters of a search, the options of a request or independent settings, describe separate things and are not a violation.",
      message: "状態は排他的なstatusを持つ判別共用体で表し、booleanフラグの組を使わない。",
      cutoff: 0.8,
      location: {
        question:
          "Select the declaration of the boolean flags or optional fields that describe one piece of state.",
        cutoff: 0.8,
      },
    }),
    defineDecisionRule({
      id: "server-state-tanstack-query",
      target: "file",
      question:
        "Does this code, running in the browser, fetch, cache or synchronize server data with something other than TanStack Query or the Query and Command of Effect UI, such as fetch inside useEffect, SWR or a hand-written cache? Answer no when server data in the browser goes only through TanStack Query or Effect UI, when the file runs only on a server, in a Worker or in a command-line tool, when the file is part of plover, the framework that carries Effect UI queries between the Worker and the browser, or when the file handles no server data. A file that a static site built with it, such as a search index that a plain script of that site loads, is part of the site and not server data. Creating an API client such as a better-auth or Eden client, which fetches nothing until a query calls it, is not a violation.",
      message: "ブラウザのサーバー状態はTanStack QueryかEffect UIのQuery・Commandだけで扱う。",
      cutoff: 0.8,
      location: {
        question:
          "Select the code that fetches, caches or synchronizes server data outside TanStack Query and Effect UI.",
        cutoff: 0.8,
      },
    }),
    defineDecisionRule({
      id: "ui-state-effect-atom",
      target: "file",
      question:
        "Does this code hold client-side UI state with something other than effect-atom, such as useState, useReducer, React context used as a store, zustand, jotai or redux? Answer no when client-side UI state is held only by effect-atom, or when the file holds none. effect-atom is Atom from effect/reactivity, read and written through @effect/atom-react hooks such as useAtomValue and useAtomSet. Creating a TanStack Query QueryClient or configuring the router, which hold no UI state, is not a violation.",
      message: "UI状態はeffect-atomだけで扱う。",
      cutoff: 0.8,
      location: {
        question: "Select the code that holds client-side UI state outside effect-atom.",
        cutoff: 0.8,
      },
    }),
    defineDecisionRule({
      id: "read-structure-not-pattern",
      target: "file",
      select: (_file, { context }: SelectMatch) => appliesRegExpIn(context.sourceCode.ast),
      question: Arr.join(" ")([
        "Does this production code apply a regular expression to any of these three kinds of input:",
        "(1) structured, grammatical, quoted, or escaped input such as HTML, XML, Markdown, YAML frontmatter, JSON, TOML, TypeScript or JavaScript source, or shell command strings for extraction, stripping, splitting, or replacement instead of using a parser or AST;",
        "(2) file path segments or extensions, URLs or schemes, or ISO date or duration strings where standard APIs or installed libraries such as pathe, @r_masseater/quinvaro, effect/Path, URL, URLPattern, or effect/DateTime apply;",
        "or (3) display strings emitted by our own code, hooks, or scripts being parsed back with a regular expression instead of passing JSON or typed structured data?",
        "Only these three kinds of input count.",
        "Answer no when no regular expression in the file is applied to them, for example when its regular expressions only convert the case of identifiers or match words, characters, or whitespace in plain text.",
        "Also answer no when every regular expression applied to them falls within one of the four allowed boundaries:",
        "(a) an external specification or API that explicitly requires a regular expression, such as hook matcher patterns, search tool inputs, or test expectation patterns;",
        String.raw`(b) Unicode character property checks such as \p{Script=Han} or single whitespace-run normalization such as \s+ with the u flag that are not mixed with structural extraction;`,
        "(c) minimal terminal token patterns in a lexer or scanner for a custom format without a dedicated parser, where nesting and context are handled by the parser over the token stream;",
        "or (d) a boundary schema constraint passed to Schema.isPattern as a single ^...$ token with the u flag for an unstructured identifier such as a slug, fixed-length hex string, or UUID.",
      ]),
      message:
        "構造や文法、型がある対象や自前出力の読み戻しに正規表現を使わず、公式リーダーやパーサー、標準API、構造化データで扱う。",
      cutoff: 0.8,
      location: {
        question:
          "Select the code that applies a regular expression to structured input, paths, URLs, ISO dates, or self-emitted display strings.",
        cutoff: 0.8,
      },
    }),
  ],
});
