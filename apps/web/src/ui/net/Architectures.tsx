import { netPicture, type Net } from "@grooph/core/net";
import { useMemo } from "react";

import "./architectures.css";

// The files ship together so the list and a direct address work offline.
const documents = import.meta.glob<Net>("../../../../../architectures/*.grooph-net.json", { eager: true, import: "default" });
const nets = Object.values(documents).sort((a, b) => a.name.localeCompare(b.name, "en"));

export const architecture = (id: string) => nets.find((net) => net.id === id);
export const architectureHref = (net: Net) => `#/templates/architecture/${net.id}`;

function Card({ net }: { net: Net }) {
  const source = net.sources?.[0];
  // A separate image keeps the preview's marks out of the page's accessibility tree and tab order.
  const src = useMemo(() => "data:image/svg+xml," + encodeURIComponent(netPicture(net)), [net]);
  return (
    <li>
      <a className="architecture-card" href={architectureHref(net)} data-architecture={net.id}>
        <img src={src} alt="" loading="lazy" />
        <span className="template-text">
          <span className="template-title">{net.name}</span>
          {source && <span className="template-when">After {[source.authors || source.title, source.year].filter(Boolean).join(", ")}</span>}
        </span>
      </a>
    </li>
  );
}

export default function Architectures() {
  return (
    <section aria-labelledby="architectures-title">
      <h2 className="list-title" id="architectures-title">Architectures</h2>
      <ul className="template-list" aria-label="Architectures">
        {nets.map((net) => <Card net={net} key={net.id} />)}
      </ul>
    </section>
  );
}
