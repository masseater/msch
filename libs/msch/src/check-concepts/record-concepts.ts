import { enableCompileCache, setSourceMapsSupport } from "node:module";

enableCompileCache();
setSourceMapsSupport(true, { nodeModules: true });

const { recordConcepts } = await import("./record-facts.ts");

recordConcepts();
