#!/usr/bin/env node
/** Build grooph on a page and its optional net drawer after core is built. */
import { join } from "node:path";
import { bundleBrowser, pkg } from "./bundle.mjs";

await bundleBrowser(join(pkg, "dist", "browser"));
console.log("built dist/browser/grooph.js, grooph-net.js, grooph.global.js, and grooph-net.global.js");
