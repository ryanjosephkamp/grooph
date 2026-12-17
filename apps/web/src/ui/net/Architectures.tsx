import { netPicture, type Net } from "@grooph/core/net";
import { useRef } from "react";

import { useLook, useMedia, type Look } from "./look.js";

import "./architectures.css";

// The files ship together so the list and a direct address work offline.
const documents = import.meta.glob<Net>("../../../../../architectures/*.grooph-net.json", { eager: true, import: "default" });
const nets = Object.values(documents).sort((a, b) => a.name.localeCompare(b.name, "en"));

export const architecture = (id: string) => nets.find((net) => net.id === id);
export const architectureHref = (net: Net) => `#/templates/architecture/${net.id}`;

const previews = new Map<Net, { key: string; src: string }>();
function preview(net: Net, look: Look, form: "light" | "dark") {
  const key = (look?.id ?? "paper") + form;
  const cached = previews.get(net);
  if (cached?.key === key) return cached.src;
  const raw = netPicture({ ...net, sources: [], symbols: [] }, { theme: look ? "auto" : form, title: false, legend: false, summary: "" });
  const src = "data:image/svg+xml," + encodeURIComponent(look ? look.picture(raw, form) : raw);
  previews.set(net, { key, src });
  return src;
}

function Card({ net, src }: { net: Net; src: string }) {
  const source = net.sources?.[0];
  // A separate image keeps the preview's marks out of the page's accessibility tree and tab order.
  return (
    <li>
      <a className="architecture-card" href={architectureHref(net)} data-architecture={net.id}>
        <img src={src} alt="" />
        <span className="template-text">
          <span className="template-title">{net.name}</span>
          <span className="template-when">{net.description?.split(/(?<=[.!?])\s/)[0]}</span>
          {source && <span className="template-when">After {[source.authors || source.title, source.year].filter(Boolean).join(", ")}</span>}
        </span>
      </a>
    </li>
  );
}

export default function Architectures() {
  const section = useRef<HTMLElement>(null);
  const look = useLook(section);
  const form = useMedia("(prefers-color-scheme: dark)") ? "dark" : "light";
  return (
    <section className="net-cards" ref={section} aria-labelledby="architectures-title">
      <h2 className="list-title" id="architectures-title">Architectures</h2>
      <ul className="template-list" aria-label="Architectures">
        {nets.map((net) => <Card net={net} key={net.id} src={preview(net, look, form)} />)}
      </ul>
    </section>
  );
}
