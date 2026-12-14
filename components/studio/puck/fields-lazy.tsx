"use client";

import dynamic from "next/dynamic";

/**
 * The editor's custom fields (fields.tsx), loaded only when the editor shows them.
 *
 * The Puck config is shared by the editor and the public site. Imported directly, fields.tsx — and through it the whole
 * Puck editor package — went to every visitor of a Puck page (~150 KB of JS). Through `dynamic` the config only holds a
 * small loader; the fields' code is fetched when Studio renders a field, never on the public site.
 */

const load = () => import("@/components/studio/puck/fields");

export const LinkFieldInput = dynamic(() => load().then((m) => m.LinkFieldInput), { ssr: false });
export const MediaFieldInput = dynamic(() => load().then((m) => m.MediaFieldInput), { ssr: false });
export const ColorFieldInput = dynamic(() => load().then((m) => m.ColorFieldInput), { ssr: false });
export const AnimationFieldInput = dynamic(() => load().then((m) => m.AnimationFieldInput), { ssr: false });
export const ScreenFlagsFieldInput = dynamic(() => load().then((m) => m.ScreenFlagsFieldInput), { ssr: false });
export const PositionFieldInput = dynamic(() => load().then((m) => m.PositionFieldInput), { ssr: false });
export const MobileModeFieldInput = dynamic(() => load().then((m) => m.MobileModeFieldInput), { ssr: false });
