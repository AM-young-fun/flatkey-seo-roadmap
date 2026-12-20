"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import s from "./DirectorySelect.module.css";

type Props = {
  label: string;
  value: string;
  options: readonly {value: string; label: string}[];
  onChange: (value: string) => void;
  className?: string;
  icon?: ReactNode;
  disabled?: boolean;
};

function position(trigger: HTMLElement, list: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + 10;
  const top = (viewport?.offsetTop ?? 0) + 10;
  const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 20;
  const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - 20;
  const width = Math.max(0, right - left);
  list.style.maxWidth = Math.min(width, Math.max(rect.width, 420)) + "px";
  list.style.minWidth = Math.min(width, Math.max(164, rect.width)) + "px";
  const below = bottom - rect.bottom - 6;
  const above = rect.top - top - 6;
  const upward = below < Math.min(336, list.scrollHeight + 2) && above > below;
  const space = Math.max(0, Math.min(bottom - top, upward ? above : below));
  list.style.maxHeight = Math.min(336, space) + "px";
  const box = list.getBoundingClientRect();
  list.style.left = Math.max(left, Math.min(rect.left, right - box.width)) + "px";
  list.style.top = Math.max(top, Math.min(bottom - box.height, upward ? rect.top - 6 - box.height : rect.bottom + 6)) + "px";
  list.style.visibility = "visible";
}

// Only move the list's own scroller. scrollIntoView may move the page or an enclosing dialog.
function reveal(list: HTMLElement, index: number) {
  const option = list.children[index] as HTMLElement | undefined;
  if (!option) return;
  const top = option.offsetTop - 4;
  const bottom = option.offsetTop + option.offsetHeight + 4;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

export function DirectorySelect({label, value, options, onChange, className, icon, disabled}: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", at: 0 });
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [highlight, setHighlight] = useState(0);
  const selected = options.findIndex(option => option.value === value);
  const active = Math.min(highlight, options.length - 1);
  const inactive = !!disabled || !options.length;
  const open = !!host && !inactive;
  const current = options[selected]?.label ?? label;

  function show(index = Math.max(0, selected)) {
    const button = trigger.current;
    if (!button || inactive) return;
    button.focus({preventScroll: true});
    setHighlight(index);
    // A modal makes the rest of the document inert, including body-level portals.
    setHost(button.closest<HTMLDialogElement>("dialog[open]") ?? document.body);
  }
  function choose(index: number) {
    const option = options[index];
    setHost(null);
    trigger.current?.focus({preventScroll: true});
    if (option && option.value !== value) onChange(option.value);
  }

  useLayoutEffect(() => {
    const button = trigger.current, menu = list.current;
    if (!open || !button || !menu) return;
    // The top layer also escapes transformed and overflow-clipped ancestors.
    // Older engines fall back to fixed positioning in the nearest modal or body.
    if (menu.isConnected && typeof menu.showPopover === "function") menu.showPopover();
    const place = () => position(button, menu);
    place();
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(button) && !path.includes(menu)) setHost(null);
    };
    const scroll = (event: Event) => { if (event.target !== menu) place(); };
    const resize = new ResizeObserver(place);
    resize.observe(button);
    resize.observe(menu);
    const visible = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && !document.hidden) setHost(null); });
    visible.observe(button);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      resize.disconnect();
      visible.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
      if (menu.isConnected && typeof menu.hidePopover === "function") menu.hidePopover();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && list.current) reveal(list.current, active);
  }, [open, active, options.length]);

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (inactive || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    if (key === "Tab") { setHost(null); return; }
    if (key === "Escape" || (event.altKey && key === "ArrowUp")) {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      setHost(null);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (!event.repeat) {
        if (open) choose(active);
        else show();
      }
      return;
    }
    const last = options.length - 1;
    if (key === "Home" || key === "End") {
      event.preventDefault();
      show(key === "Home" ? 0 : last);
      return;
    }
    if (key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === "PageUp") {
      event.preventDefault();
      if (!open) show();
      else {
        const step = key.startsWith("Page") ? 8 : 1;
        setHighlight(Math.min(last, Math.max(0, active + (key.endsWith("Down") ? step : -step))));
      }
      return;
    }
    if (event.altKey || key.length !== 1) return;
    event.preventDefault();
    const now = Date.now(), character = key.toLocaleLowerCase();
    const prior = now - search.current.at < 650 ? search.current.text : "";
    const text = prior === character ? character : prior + character;
    search.current = { text, at: now };
    const start = (open ? active : Math.max(selected, 0)) + (prior && text.length === 1 ? 1 : 0);
    for (let i = 0; i <= last; i++) {
      const index = (start + i) % options.length;
      if (options[index].label.toLocaleLowerCase().startsWith(text)) { show(index); break; }
    }
  }

  return <span className={[s.field, className].filter(Boolean).join(" ")}>
    <button ref={trigger} type="button" role="combobox" className={s.trigger} disabled={inactive}
      aria-label={label} aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + "-" + active : undefined} title={current}
      onKeyDown={keyDown} onClick={() => open ? setHost(null) : show()}>
      {icon && <span className={s.icon} aria-hidden="true">{icon}</span>}
      <span className={s.value} dir="auto">{current}</span>
      <svg aria-hidden="true" className={s.chevron} width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {open && host && createPortal(
      <div ref={list} id={id} role="listbox" aria-label={label} className={s.menu} popover="manual"
        onMouseDown={event => event.preventDefault()}>
        {options.map((item, index) => <div key={item.value} id={id + "-" + index} role="option"
          aria-selected={selected === index} data-active={active === index} className={s.option} onClick={() => choose(index)}>
          <span dir="auto">{item.label}</span>
          {selected === index && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>}
        </div>)}
      </div>, host)}
  </span>;
}
