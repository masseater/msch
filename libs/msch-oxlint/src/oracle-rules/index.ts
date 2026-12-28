import { noBoundaryInOracleTest } from "./no-boundary-in-oracle-test.ts";
import { noDisabledOracle } from "./no-disabled-oracle.ts";
import { noProductionInOracleSlots } from "./no-production-in-oracle-slots.ts";
import { noTautologicalCheck } from "./no-tautological-check.ts";
import { noTestExportsOrImports } from "./no-test-exports-or-imports.ts";
import { oracleFileOnly } from "./oracle-file-only.ts";
import { probeForm } from "./probe-form.ts";
import { pureOracleSlots } from "./pure-oracle-slots.ts";
import { replayableSeed } from "./replayable-seed.ts";
import { requireBoundaryWitness } from "./require-boundary-witness.ts";

/** @hime5 msch-oxlint.oracle-rules.plugin */
const oracleLintPlugin = {
  meta: { name: "msch-oracle" },
  rules: {
    "no-test-exports-or-imports": noTestExportsOrImports,
    "oracle-file-only": oracleFileOnly,
    "no-disabled-oracle": noDisabledOracle,
    "pure-oracle-slots": pureOracleSlots,
    "no-production-in-oracle-slots": noProductionInOracleSlots,
    "no-boundary-in-oracle-test": noBoundaryInOracleTest,
    "no-tautological-check": noTautologicalCheck,
    "replayable-seed": replayableSeed,
    "probe-form": probeForm,
    "require-boundary-witness": requireBoundaryWitness,
  },
} as const;

export default oracleLintPlugin;
