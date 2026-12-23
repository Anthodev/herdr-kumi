// A result's right-click menu, opened as a popup with props { menu: { root, on, path, id, line,
// column, text, replace } }. `path` (under root) is the file; `id`, `line` and `column` name a
// match in it, and `text` is that match's line. `replace`: the list can be replaced now.
// ↑/↓ move, Enter runs, Esc closes. Drawn like Herdr's own menu.
// What needs a program is left for the panel (ops.js); the clipboard is written here.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { props, closeOverlay, run, theme } from "herdr";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";
import { meta, monoFont, rail, sizes } from "./eva.js";

// kumi: the clone's name. The app and copy icons are file-explorer's (same repository, unchanged),
// copied here: Kumi doesn't ship file-explorer. The rows and colors are typed for `tsc`.
// kumi: the Console look (eva.js): square rows of the density's height, in its own frame (it is
// opened with `frame: "none"`).
const MOD = "kumi-project-search";
const ICON = {
  settings: "mods/workspace-chrome/settings.svg",
  open: "mods/workspace-chrome/file-text.svg", app: `mods/${MOD}/open.svg`, reveal: "mods/workspace-chrome/folder.svg",
  copy: `mods/${MOD}/copy.svg`, replace: `mods/${MOD}/replace.svg`, dismiss: "mods/workspace-chrome/x.svg",
};

// Rows: { label, icon, act(cx), rule? (a line above) } and { section } (a heading, not a choice).
function rows(m, apps) {
  if (!m.path) return [];
  const target = { panel: m.panel, revision: m.revision, root: m.root, on: m.on, path: m.path, id: m.id ?? null }, abs = ops.under(m.root, m.path);
  /** @type {any[]} */
  const out = [{ section: m.id ? `${ops.base(m.path)} · line ${m.line}` : ops.base(m.path) }];
  out.push({ label: "Open in Editor", icon: "open", act: () => ops.request({ op: "open", ...target }) });
  for (const { id, label } of external.choices(apps, { path: abs })) {
    out.push({ label, icon: external.isReveal(id) ? "reveal" : "app", act: () => ops.request({ op: "app", app: id, ...target }) });
  }
  out.push({ label: "Copy Path", icon: "copy", rule: true, act: (cx) => cx.write_to_clipboard(abs) });
  out.push({ label: "Copy Relative Path", icon: "copy", act: (cx) => cx.write_to_clipboard(m.path) });
  if (m.id && typeof m.text === "string") out.push({ label: "Copy Line", icon: "copy", act: (cx) => cx.write_to_clipboard(m.text) });
  if (m.replace) out.push({ label: m.id ? "Replace" : "Replace in File", icon: "replace", rule: true, act: () => ops.request({ op: "replace", ...target }) });
  out.push({ label: "Dismiss", icon: "dismiss", rule: !m.replace, act: () => ops.request({ op: "dismiss", ...target }) });
  if (apps?.settingsInstalled) out.push({ label: "Configure external apps…", icon: "settings", rule: true,
    act: () => run("mod.open", { name: "powertools-settings" }) });
  return out;
}

export default class Menu {
  init(cx) {
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.handle.focus();
    const menu = props()?.menu;
    if (menu?.path && !menu.on) cx.spawn(async (cx) => {
      this.apps = await external.load(menu.on);
      this.at = 0;
      cx.notify();
    });
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = props() ?? {};
    const list = rows(p.menu ?? {}, this.apps);
    const choices = list.filter((r) => r.act);
    const choose = (r, cx) => {
      closeOverlay(p.overlay);
      r.act(cx);
    };
    const z = sizes(), head = z.compact ? 18 : 24;
    const section = (r) => h_flex().h(head).px(z.pad).items_center()
      .child(div().min_w(0).truncate().font_family(monoFont()).text_size(z.mono - 0.5).text_color(meta(t)).child(r.section));
    const choice = (r, i) => h_flex()
      .id(`mi-${i}`)
      .relative()
      .h(z.row)
      .px(z.pad)
      .gap(9)
      .items_center()
      .cursor_pointer()
      .text_color(t.foreground)
      .when(choices[this.at] === r, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(choices[this.at] !== r, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => choose(r, cx))
      .child(svg(ICON[r.icon]).size(z.compact ? 12 : 14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(r.label));
    const draw = (r, i) =>
      v_flex()
        .flex_none()
        .when(Boolean(r.rule), (el) => el.child(div().my(4).h(1).bg(t.border)))
        .child(r.section ? section(r) : choice(r, i));
    const long = list.reduce((h, r) => h + (r.rule ? 9 : 0) + (r.section ? head : z.row), 10) > 530;
    const items = list.map(draw);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .py(4)
      .bg(t.popover)
      .border_1()
      .border_color(t.raised)
      .text_size(z.text - 1)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % choices.length;
        else if (e.key === "up") this.at = (this.at + choices.length - 1) % choices.length;
        else if (e.key === "enter") { if (choices[this.at]) choose(choices[this.at], cx); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        if (long && (e.key === "up" || e.key === "down")) this.scroll.scroll_to_item(list.indexOf(choices[this.at]));
        cx.notify();
      })
      .children(long ? [v_flex().id("menu-rows").h(520).overflow_y_scrollbar().track_scroll(this.scroll).children(items)] : items);
  }
}
