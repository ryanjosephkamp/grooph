import { globalSlot } from "./internal.js";
import { createDrawer } from "./net-drawer.js";

const shared = globalSlot();
if (shared.register) shared.register(createDrawer);
else shared.pending ??= createDrawer;
