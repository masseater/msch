import { createRequire, registerHooks } from "node:module";

/** @hime5 msch.kuromojin.kuromojin */
export const KUROMOJIN = "kuromojin";

/** @hime5 msch.kuromojin.on-lindera */
const ON_LINDERA = "@r_masseater/textlint-rule-preset-ja/kuromojin";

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
