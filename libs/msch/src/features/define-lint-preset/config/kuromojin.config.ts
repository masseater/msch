import { createRequire, registerHooks } from "node:module";

/**
 * Tokenizer package the Japanese textlint rules import.
 * @hime5 msch.kuromojin.kuromojin
 */
export const KUROMOJIN = "kuromojin";

/**
 * Drop-in for kuromojin that tokenizes with Lindera, which is faster and needs no dictionary
 * download.
 * @hime5 msch.kuromojin.on-lindera
 */
const ON_LINDERA = "@r_masseater/textlint-rule-preset-ja/kuromojin";

/** Loads CommonJS modules so that their imports of kuromojin get the Lindera drop-in. */
export const requireWithLinderaKuromojin = (parentUrl: string): NodeJS.Require => {
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      if (specifier === KUROMOJIN) {
        return nextResolve(ON_LINDERA, { ...context, parentURL: import.meta.url });
      }
      return nextResolve(specifier, context);
    },
  });
  return createRequire(parentUrl);
};
