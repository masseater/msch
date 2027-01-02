import { SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS, SCRIPT_LANGUAGE } from "@r_masseater/msch-vocabulary";
import { hasExtension } from "@r_masseater/quinvaro";
import { Effect, Schema } from "effect";
import { parse } from "vite-plus";

const isJsx = hasExtension([SCRIPT_EXTENSION.tsx, SCRIPT_EXTENSION.jsx, ...JSX_MODULE_EXTENSIONS]);

const languageOf = (
  file: string,
): typeof SCRIPT_LANGUAGE.typescript | typeof SCRIPT_LANGUAGE.tsx => {
  if (isJsx(file)) {
    return SCRIPT_LANGUAGE.tsx;
  }
  return SCRIPT_LANGUAGE.typescript;
};

const taggedError = Schema.TaggedError;

class ScriptUnreadable extends taggedError<ScriptUnreadable, { readonly brand: unique symbol }>()(
  "ScriptUnreadable",
  {
    file: Schema.String,
    cause: Schema.Defect(),
  },
) {}

type Parsed = Awaited<ReturnType<typeof parse>>;

export const parseScript = (
  file: string,
  source: string,
): Effect.Effect<Parsed, ScriptUnreadable> =>
  Effect.tryPromise({
    try: () => parse(file, source, { lang: languageOf(file) }),
    catch: (cause) => ScriptUnreadable.make({ file, cause }),
  });
