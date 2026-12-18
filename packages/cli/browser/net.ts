import { GroophError, __registerNet } from "./module.js";
import { createDrawer } from "./net-drawer.js";

__registerNet(createDrawer(GroophError));
