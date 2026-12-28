import type { Order, Slot } from "./flatkey-weekly.cjs";
export function classify(o: Partial<Order>): "Token" | "API" | "GPU" | "Other";
export function rank(o: Partial<Order>): number;
export function deferredSlots(slots: Slot[]): Set<string>;
