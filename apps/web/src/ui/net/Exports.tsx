import { SHARE_LINK_WARN, type Net } from "@grooph/core";
import { canonicalizeNet, netOutlineMarkdown } from "@grooph/core/net";
import { useState } from "react";

import { copyText, download } from "../../doc/exportPackage.js";
import { svgToPng } from "../../doc/keep.js";
import { mermaidFile, netFile, netLink } from "../../doc/nets.js";
import { AS_THE_SCREEN } from "../landing/Chrome.js";
import { InLook, LookChoice, useLook } from "../pictureLook.js";

export function Exports({ net, picture, concrete, shareOnly }: { net: Net; picture: () => string; concrete: boolean; shareOnly: boolean }) {
  const [problem, setProblem] = useState("");
  const [look, choose] = useLook();
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  function url() {
    setProblem("");
    try {
      return netLink(net, location.origin + location.pathname);
    } catch {
      setProblem("Could not make a link for this net. Check its issues or export the document.");
    }
  }

  async function png() {
    setBusy(true);
    setProblem("");
    try {
      download(netFile(net, "png"), await svgToPng(picture(), 2), "image/png");
    } catch {
      setProblem("Could not make the PNG. The SVG has the same drawing.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const value = url();
    if (!value) return;
    setLink(value);
    setCopied(await copyText(value).catch(() => false));
  }

  return (
    <div className="inspector">
      {!shareOnly && (
        <>
          <LookChoice look={look} choose={choose} />
          {look ? <InLook doc={net} look={look} choose={choose} file={netFile(net, "svg").slice(0, -4)} /> : null}
          <div className="export-actions">
            {look ? null : (
              <>
                <div className="site-theme" style={AS_THE_SCREEN}>
                  <button type="button" className="btn" data-pictures="" aria-haspopup="menu" aria-expanded={false}>Picture theme</button>
                </div>
                <button type="button" className="btn" onClick={() => download(netFile(net, "svg"), picture(), "image/svg+xml")}>Picture (SVG)</button>
                <button type="button" className="btn" disabled={busy} onClick={() => void png()}>Picture (PNG)</button>
              </>
            )}
            <button type="button" className="btn" onClick={() => download(netFile(net, "mmd"), mermaidFile(net), "text/plain")}>Mermaid (.mmd)</button>
            <button type="button" className="btn" onClick={() => download(netFile(net, "grooph-net.json"), canonicalizeNet(net), "application/json")}>Document (.grooph-net.json)</button>
            <button type="button" className="btn" onClick={() => download(netFile(net, "md"), netOutlineMarkdown(net, { concrete }), "text/markdown")}>Outline (.md)</button>
          </div>
        </>
      )}
      {problem && <p className="refusal" role="alert">{problem}</p>}
      <p className="field-hint">Anyone with the link can read and keep the whole net.</p>
      <div className="export-actions">
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>Copy link</button>
        {typeof navigator.share === "function" && (
          <button type="button" className="btn" onClick={() => {
            const value = url();
            if (value) void navigator.share({ title: net.name, url: value }).catch(() => undefined);
          }}>Share…</button>
        )}
      </div>
      {link && (
        <>
          <p className="field-hint" role="status">
            {copied ? "Copied." : "Select the link and copy it."}
            {link.length > SHARE_LINK_WARN && " Some messengers cut long links. Send the document instead."}
          </p>
          <input aria-label="The link" className="input mono" value={link} readOnly onFocus={(e) => e.currentTarget.select()} />
        </>
      )}
    </div>
  );
}
