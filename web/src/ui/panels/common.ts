// What the side panels share.
import type { App } from "../../app/app.ts";

/**
 * A side panel. It rebuilds only when its signature changes and the user is not using it
 * (see installPanels in ../panels.ts).
 */
export interface Panel { id: string; title: string; sig: (app: App) => string; build: (app: App) => HTMLElement }

/** Let go of a control once it changes, so the tracker's keys work again. */
export const blurAfter = (el: HTMLElement) => {
  el.addEventListener("change", () => (el as HTMLInputElement).blur());
  return el;
};
