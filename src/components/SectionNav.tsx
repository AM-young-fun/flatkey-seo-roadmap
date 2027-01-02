"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SeoAnchor } from "./SeoAnchor";

export type Section = { id: string; label: string; icon?: ReactNode };

// Read positions in DOM order, including the last short section which may
// never reach the sticky header. No history entries on passive scrolling.
export function visibleSection(tops: number[], line: number, atEnd: boolean) {
  if (atEnd) return tops.length - 1;
  for (let i = tops.length - 1; i >= 0; i--) if (tops[i] <= line) return i;
  return 0;
}

export function SectionNav({ items, label, className }: {
  items: readonly Section[]; label: string; className: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    let frame = 0;
    let current = "";
    const measure = () => {
      frame = 0;
      const sections = items.flatMap(({id}) => {
        const target = document.getElementById(id);
        if (!target || !target.getClientRects().length) return [];
        return [{id, top: target.getBoundingClientRect().top}];
      });
      if (!sections.length) return;
      const root = document.documentElement;
      const atEnd = window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 2;
      const box = nav.getBoundingClientRect();
      const line = Math.max(box.bottom, 0) + Math.min(120, window.innerHeight * .18);
      const id = sections[visibleSection(sections.map(s => s.top), line, atEnd)].id;
      if (id !== current) {
        current = id;
        setActive(id);
      }
      // Only scroll the shortcut strip, never the document or keyboard focus.
      const link = nav.querySelector<HTMLElement>('[href="#' + id + '"]');
      if (link && nav.scrollWidth > nav.clientWidth) {
        const rect = link.getBoundingClientRect();
        if (rect.left < box.left - 1 || rect.right > box.right + 1)
          nav.scrollLeft += (rect.left + rect.right - box.left - box.right) / 2;
      }
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(queue);
    resize.observe(nav);
    for (const {id} of items) {
      const target = document.getElementById(id);
      if (target) resize.observe(target);
    }
    const initial = items.find(item => "#" + item.id === location.hash);
    if (initial && window.scrollY <= 1) document.getElementById(initial.id)?.scrollIntoView({ block: "start" });
    queue();
    window.addEventListener("scroll", queue, {passive:true});
    window.addEventListener("resize", queue);
    window.addEventListener("hashchange", queue);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      window.removeEventListener("hashchange", queue);
    };
  }, [items]);
  return <nav ref={ref} aria-label={label} className={className} data-section-nav="">
    {items.map(({id,label: name,icon}) => <SeoAnchor key={id} href={"#"+id}
      aria-current={id === active ? "location" : undefined}>{icon}{name}</SeoAnchor>)}
  </nav>;
}
