import { useId } from "react";

export function HeatMark({ size = 18 }: { size?: number }) {
  const id = useId();
  return <svg aria-hidden="true" viewBox="0 0 24 24" height={size} width={size} fill="none">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0.85" y2="1">
      <stop stopColor="#ffbf49"/><stop offset=".56" stopColor="#ff6b1d"/><stop offset="1" stopColor="#ed3814"/>
    </linearGradient></defs>
    <path fill={`url(#${id})`} d="M13 1.2C14.4 8.7 5.6 8 7.5 14.5c-1.9-.6-2.7-2.4-2.5-4.9C-.8 16.7 5.3 23 12 23c6.9 0 11.1-6.7 7.6-13.1-.2 2.2-1.4 3.4-2.3 3.8 1.4-5.8-.6-9.4-4.3-12.5Z"/>
    <path fill="#ffe2a2" d="M12.3 11.4c1 3.7-4.3 4.3-3.9 7.7.4 4.2 7.2 4.5 7.8 0 .1-1.2-.4-2.6-1-3.7-.2 1-.7 1.5-1.1 1.7s.8-3.3-1.8-5.7Z"/>
  </svg>;
}
