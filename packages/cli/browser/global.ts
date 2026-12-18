import { GroophError } from "./index.js";
import * as svg from "../../core/dist/src/picture/svg.js";
import { globalSlot, registerGlobal } from "./internal.js";

export * from "./index.js";
Object.assign(globalSlot(), svg);
registerGlobal(GroophError);
