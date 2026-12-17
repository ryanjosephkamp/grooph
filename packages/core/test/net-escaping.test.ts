import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

import { PICTURE_THEMES, netPicture, parseNet, themed, type Net } from "../src/index.js";

// Read the XML tree independently of the writer. Keep the parser out of the browser package.
function parsePictures(pictures: string[]): { tags: string[]; attributes: string[]; text: string[] }[] {
  return JSON.parse(execFileSync("python3", ["-c", `
import json, sys, xml.etree.ElementTree as ET
def parse(svg):
    root = ET.fromstring(svg)
    tags = sorted(set(node.tag for node in root.iter()))
    attributes = sorted(set(key for node in root.iter() for key in node.attrib))
    text = [node.text for node in root.iter() if node.tag.split('}')[-1] in ('title', 'desc', 'text') and node.text]
    return dict(tags=tags, attributes=attributes, text=text)
print(json.dumps([parse(svg) for svg in json.load(sys.stdin)]))
`], { input: JSON.stringify(pictures), encoding: "utf8", maxBuffer: 4_000_000 }));
}

test("net strings stay text in every palette and picture theme", () => {
  const payload = '"><img src=x onerror="x()"></style><svg onload="x()"><script>x()</script>&amp;]]>';
  const word = (key: string) => key + payload;
  const doc: Net = {
    groophNet: 0, version: 1, id: "net", name: word("name"), description: word("description"),
    paths: [{ id: "train", name: word("path"), description: 'path"><x/>&' }, { id: "run", name: 'run"><x/>&' }],
    sources: [{ title: 'paper"><x/>&', authors: 'authors"><x/>&', figure: 'figure"><x/>&', url: word("url") }],
    symbols: [{ name: 'sym"><x/>&', value: 'val"><x/>&', meaning: 'meaning"><x/>&' }],
    blocks: [
      { id: "x", name: word("first"), kind: { custom: word("kind") }, params: { [word("param")]: word("value") },
        paths: ["train"], note: word("block-note"), formula: word("formula"), repeat: word("repeat"), weights: word("weights") },
      { id: "y", name: word("second"), kind: "linear", weights: word("weights") },
    ],
    links: [{ id: "edge", from: "x", to: "y", shape: word("shape"), label: word("label"), note: word("edge-note"),
      paths: ["train"], broadcast: true, stopGradient: true }],
  };
  assert.deepEqual(parseNet(doc).issues, []);
  for (const item of [doc, ...doc.blocks, ...doc.links, ...doc.paths!]) {
    const id = item.id;
    item.id = payload;
    assert.ok(!parseNet(doc).net);
    item.id = id;
  }
  const tags = new Set("svg title desc style rect text g path circle defs pattern filter feTurbulence feDisplacementMap".split(" "));
  const attributes = new Set(("class data-picture viewBox width height role font-family x y style font-size font-weight transform " +
    "data-net-shapes data-link data-edge d fill stroke-width stroke-linejoin stroke-linecap data-block data-family data-card rx " +
    "fill-opacity text-anchor cx cy r data-key data-families data-look id patternUnits filterUnits type baseFrequency numOctaves " +
    "seed result in in2 scale xChannelSelector yChannelSelector data-broadcast data-stop-gradient stroke-dasharray data-symbol data-path opacity").split(" "));
  const required = ["name", "first", "second", "kind", "param", "value", "block-note", "formula", "repeat", "weights",
    "shape", "label", "edge-note", "path"].map(word);
  required.push(...["path", "run", "authors", "figure", "sym", "val", "meaning"].map((s) => s + '"><x/>&'));
  const pictures: string[] = [];
  // The credit uses the title in the absence of authors. URLs and the net description
  // are normally outside the drawing. Exercise them in the accessible summary as well.
  const source = doc.sources![0]!;
  const credit = { ...doc, sources: [{ ...source, authors: undefined }] };
  const summary = [doc.description, source.url].join("\n");
  for (const theme of ["auto", "light", "dark"] as const) {
    const options = { formulas: true, notes: true };
    for (const look of PICTURE_THEMES) {
      // The app's look.picture delegates to themed with the selected form.
      const draw = (net: Net, summary?: string) => look === "paper" ? netPicture(net, { ...options, summary, theme }) :
        themed(netPicture(net, { ...options, summary }), look, theme);
      pictures.push(draw(doc), draw(credit, summary));
    }
  }
  const parsed = parsePictures(pictures);
  for (const [i, picture] of parsed.entries()) {
    for (const tag of picture.tags) {
      assert.ok(tag.startsWith("{http://www.w3.org/2000/svg}") && tags.has(tag.split("}")[1]!), tag);
    }
    for (const name of picture.attributes) assert.ok(attributes.has(name), name);
    const values = i % 2 ? [source.title, doc.description!, source.url!] : required;
    for (const value of values) assert.ok(picture.text.some((text) => text.includes(value)), value);
  }
});
