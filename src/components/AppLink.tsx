"use client";

import Link, { useLinkStatus } from "@/components/SeoLink";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { interactionFeedback } from "@/lib/interaction-feedback";

function LinkFeedback() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (pending) return interactionFeedback.begin("navigation", "正在打开页面…");
  }, [pending]);
  return <span hidden data-link-feedback="" data-navigation-pending={pending || undefined} aria-hidden="true" />;
}

// Let Next decide whether navigation is pending. Modified clicks, downloads,
// external links and cancelled onNavigate callbacks retain native behavior.
export default function AppLink({ children, className, prefetch, onFocus, onPointerEnter,
  onPointerLeave, onTouchStart, ...props }: ComponentProps<typeof Link>) {
  // A page can display hundreds of links at once. Warm just the intended
  // destination and preserve explicit opt-ins and opt-outs from callers.
  const [intent, setIntent] = useState<typeof props.href | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, [props.href]);
  const warm = () => {
    if (prefetch === undefined && intent !== props.href) setIntent(props.href);
  };
  return <Link {...props} className={[className, "feedback-link"].filter(Boolean).join(" ")}
    prefetch={prefetch === undefined ? (intent === props.href ? null : false) : prefetch}
    onFocus={e => { onFocus?.(e); if (!e.defaultPrevented) warm(); }}
    onPointerEnter={e => {
      onPointerEnter?.(e);
      if (prefetch === undefined && !e.defaultPrevented && e.pointerType === "mouse") {
        cancel();
        timer.current = setTimeout(warm, 90);
      }
    }}
    onPointerLeave={e => { cancel(); onPointerLeave?.(e); }}
    onTouchStart={e => { onTouchStart?.(e); if (!e.defaultPrevented) warm(); }}>
    {children}<LinkFeedback />
  </Link>;
}
