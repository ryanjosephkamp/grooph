import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

import { themes } from "../../doc/look.js";

export type Look = ReturnType<typeof import("../theme/themes.js").look>;

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setOn(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** Follow the stage, including a theme named in a link. Paper needs no theme download. */
export function useLook(stage: RefObject<HTMLElement | null>) {
  const [look, setLook] = useState<Look>();
  useLayoutEffect(() => {
    const el = stage.current!;
    let version = 0;
    const update = () => {
      const current = ++version;
      if (!el.dataset.look) return setLook(undefined);
      void themes().then((m) => {
        if (current === version && el.dataset.look) setLook(m.look());
      }).catch(() => undefined);
    };
    const observer = new MutationObserver(update);
    observer.observe(el, { attributes: true, attributeFilter: ["data-look"] });
    update();
    return () => { version++; observer.disconnect(); };
  }, [stage]);
  return look;
}
