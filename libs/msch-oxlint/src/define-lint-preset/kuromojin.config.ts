import { createRequire, registerHooks } from "node:module";

/** @hime5 msch-oxlint.textlint.kuromojin-entry */
export const KUROMOJIN = "kuromojin";

/** @hime5 msch.kuromojin.on-lindera */
const ON_LINDERA = import.meta.resolve("@r_masseater/textlint-rule-preset-ja/kuromojin");

export const requireWithLinderaKuromojin = (parentUrl: string): NodeJS.Require => {
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      if (specifier === KUROMOJIN) {
        return { url: ON_LINDERA, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  return createRequire(parentUrl);
};
