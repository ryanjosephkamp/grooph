import { GroophError } from "./index.js";
import { registerGlobal } from "./internal.js";

export * from "./index.js";
registerGlobal(GroophError);
