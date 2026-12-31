// The loading indicator: a small card over the centre view while a song, its samples or an import loads. It does not block the app.
import type { App } from "../app/app.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

export class LoadingView {
  private title = h("strong");
  private detail = h("span", { class: "loading-detail" });
  private fill = h("i");
  private bar = h("div", { class: "loading-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" }, this.fill);
  // Only the title is announced: the detail changes many times a second.
  readonly el = h("div", { class: "loading hidden" }, h("div", { class: "loading-title", role: "status" }, this.title), this.bar, this.detail);
  private app: App;
  constructor(app: App) { this.app = app; }

  draw() {
    const p = this.app.samples.progress;
    const now = this.app.loading.current ?? (p && {
      title: t("Loading samples"), detail: t("{n} of {total} done", { n: p.done, total: p.total }), fraction: p.done / p.total,
    });
    this.el.classList.toggle("hidden", !now);
    if (!now) { this.title.textContent = ""; return; }
    if (this.title.textContent !== now.title) this.title.textContent = now.title;
    this.detail.textContent = now.detail;
    this.bar.setAttribute("aria-label", now.title);
    this.bar.classList.toggle("unknown", now.fraction === null);
    this.fill.style.width = now.fraction === null ? "" : `${now.fraction * 100}%`;
    if (now.fraction === null) this.bar.removeAttribute("aria-valuenow");
    else this.bar.setAttribute("aria-valuenow", String(Math.round(now.fraction * 100)));
  }
}
