"use client";

import { useSyncExternalStore } from "react";

/**
 * Several free elements chosen at once (Shift + click on the canvas): they move, align and are removed together.
 * Puck itself selects one item; the group lives here and is shared by the canvas code and the action bar.
 * All members belong to one «Свободная секция».
 */

let members: string[] = [];
const listeners = new Set<() => void>();

const publish = (next: string[]) => {
  members = next;
  listeners.forEach((listener) => listener());
};

export const freeGroup = {
  get: (): string[] => members,
  has: (id: string) => members.includes(id),
  /** Adds or removes one element; the first one in a group also brings the element chosen before it. */
  toggle: (id: string, alsoSelected?: string) => {
    if (members.includes(id)) publish(members.filter((member) => member !== id));
    else publish([...(members.length ? members : alsoSelected && alsoSelected !== id ? [alsoSelected] : []), id]);
  },
  /** Keeps only the members that still exist. */
  keep: (existing: Set<string>) => {
    const next = members.filter((member) => existing.has(member));
    if (next.length !== members.length) publish(next.length > 1 ? next : []);
  },
  clear: () => {
    if (members.length) publish([]);
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const empty: string[] = [];

/** The current group, for React components (a group of one is no group). */
export function useFreeGroup(): string[] {
  const group = useSyncExternalStore(freeGroup.subscribe, freeGroup.get, () => empty);
  return group.length > 1 ? group : empty;
}
