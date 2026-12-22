import type { Order, Slot } from "./flatkey-weekly.cjs";
export const GPU_LIMIT: 3;
export function classify(o: Partial<Order>): "Token" | "API" | "GPU" | "Other";
export function rank(o: Partial<Order>): number;
export function weeklyMix(orders: Order[]): { selected: Set<string>; deferred: Set<string>; gpuCount: number };
export function deferredSlots(slots: Slot[]): Set<string>;
type Subject = { id: string; title: string };
export function permitsUpdate(previous: Subject[], next: Subject[], action: string, id?: string): boolean;
