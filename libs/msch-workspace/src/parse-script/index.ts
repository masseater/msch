import { JSX_MODULE_EXTENSIONS, SCRIPT_LANGUAGE } from "@r_masseater/msch-vocabulary";
import { hasExtension } from "@r_masseater/quinvaro";
import { parse } from "vite-plus";

const isJsx = hasExtension([".tsx", ".jsx", ...JSX_MODULE_EXTENSIONS]);

const languageOf = (
  file: string,
): typeof SCRIPT_LANGUAGE.typescript | typeof SCRIPT_LANGUAGE.tsx => {
  if (isJsx(file)) {
    return SCRIPT_LANGUAGE.tsx;
  }
  return SCRIPT_LANGUAGE.typescript;
};

export const parseScript = (file: string, source: string): ReturnType<typeof parse> =>
  parse(file, source, { lang: languageOf(file) });
