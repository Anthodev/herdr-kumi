import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, exec, keys, machines, openOverlay, panes, props, run, setShared, shared, spaces, window } from "herdr";
import { coreMachines, DEFAULT_COLOR, PALETTE, PALETTE2, markFill, place } from "./spaces.js";
// kumi: the Edit space dialog (space-edit.js), opened in place of the native rename.
import { openSpaceEditor } from "./space-edit.js";
// names: a made-up machine name while shared `names.hidden` is on.
import * as alias from "./alias.js";
import { monoFont, rail, sizes } from "./eva.js";

// kumi: both color rows as one flat list: left/right walks row one, then row two, and
// wraps; up/down keep driving the menu items, so the colors never trap them.
const ALL_COLORS = [...PALETTE, ...PALETTE2];

// How long a first press on Close stands, as the other press-again confirmations.
const CLOSE_ARM_MS = 4000;

/**
 * One menu row: its label and icon, an optional shortcut hint, check or separator, and
 * what picking it does (each action closes the menu first).
 * @typedef {{ label: string, icon: string, hint?: string, checked?: boolean,
 *   separated?: boolean, action: (cx?: any) => void }} MenuItem
 */

/** The armed Close row's words, with the tab count it would take with it. @param {number} tabs */
const closeSure = (tabs) => tabs > 1 ? `Press again to close its ${tabs} tabs` : "Press again to close it";

// kumi: a machine's label in the menu, as if/else (no nested ternaries).
const machineLabel = (name, hidden) => {
  if (!name) return "This computer";
  return hidden ? alias.machine(name) : name;
};

export function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

export const iconPath = name => `mods/workspace-chrome/${name}.svg`;

export function icon(name, size) {
  return svg(iconPath(name)).size(size).flex_none();
}

export class SidebarMenu {
  constructor(options, cx) {
    this.options = options;
    this.at = 0;
    this.colors = false;
    this.closeArmed = false;
    this.closeTimer = null;
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (options.menu !== "space") {
      this.scroll = ScrollHandle.new();
      cx.spawn(async cx => {
        try { this.coreMachines = await coreMachines(); cx.notify(); } catch {}
      });
      return;
    }
    const space = spaces().find(s => s.id === options.space);
    const cwd = space && place(space, panes());
    if (!cwd) return;
    cx.spawn(async cx => {
      try {
        const on = space.machine;
        const [top, common] = await Promise.all([
          exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
          exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
        ]);
        if (top.code === 0 && common.code === 0) {
          this.git = common.stdout.replace(/\n$/, "") === `${top.stdout.replace(/\n$/, "")}/.git` ? "main" : "linked";
          cx.notify();
        }
      } catch {}
    });
  }

  dropCloseArm() {
    this.closeArmed = false;
    this.closeTimer?.cancel?.();
    this.closeTimer = null;
  }

  /** The first press on Close: it stands four seconds, then the row is plain again. @param {any} cx */
  armClose(cx) {
    this.closeTimer?.cancel?.();
    this.closeArmed = true;
    this.closeTimer = cx?.timer?.after(CLOSE_ARM_MS, (/** @type {any} */ timerCx) => {
      if (this.closeArmed) { this.closeArmed = false; this.closeTimer = null; timerCx.notify(); }
    }) ?? null;
  }

  /** @returns {MenuItem[]} */
  machines() {
    const close = () => closeOverlay(props().overlay);
    const active = spaces().find(s => s.active)?.machine ?? null;
    const next = machinesFromSpaces();
    const names = new Set([...machines(), ...(this.coreMachines ?? [])].map(m => m.name).filter(Boolean));
    for (const remote of [...names].sort()) {
      if (!next.has(remote)) next.set(remote, null);
    }
    // names: what is drawn is made up while hidden; the order and the actions use the real names.
    const hidden = shared("names.hidden") === true;
    return [
      ...[...next].map(([name, space]) => ({
        label: machineLabel(name, hidden), icon: name ? "server" : "monitor", checked: name === active,
        action: () => {
          close();
          if (space) run("space.select", { id: space.id });
          else run("space.new", { machine: name ?? "" });
        },
      })),
      { label: "Add machine", icon: "plus", action: () => { close(); run("mod.open", { name: "machine-add" }); } },
      { label: "Manage machines", icon: "settings", action: () => { close(); run("app.settings", { section: "machines" }); } },
    ];
  }

  /** @returns {MenuItem[]} */
  spaceItems() {
    const { space: id } = this.options;
    const hintFor = (/** @type {string} */ name) => formatShortcut(keys().find(b => b.section === "global"
      && (b.action === name || b.action === `${name}:${id}`))?.keys, window()?.platform === "macos");
    const worktree = (label, action) => ({ label, icon: "git-branch", action: () => {
      this.dropCloseArm();
      closeOverlay(props().overlay);
      openOverlay({ mod: "worktree", kind: "dialog",
        ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: { space: id, action } });
    } });
    return [
      // kumi: one dialog for the name and the marker, instead of the native rename prompt.
      { label: "Edit space…", icon: "square-pen", action: () => {
        this.dropCloseArm();
        closeOverlay(props().overlay);
        openSpaceEditor(id);
      } },
      ...(this.git ? [worktree("New worktree", "new"), worktree("Open worktree", "open")] : []),
      ...(this.git === "linked" ? [worktree("Remove worktree", "remove")] : []),
      { label: "Color", icon: "circle-check", action: () => { this.dropCloseArm(); this.colors = !this.colors; this.colorAt = -1; } },
      // kumi: press again, with its tab count, is the only asking: the second press closes
      // confirmed, so Herdr asks nothing more; a space gone by then closes nothing.
      { label: this.closeArmed ? closeSure(spaces().find(s => s.id === id)?.tabs?.length ?? 0) : "Close",
        icon: this.closeArmed ? "check" : "x", hint: this.closeArmed ? undefined : hintFor("space.close"), separated: true,
        action: (cx) => {
          if (!this.closeArmed) { this.armClose(cx); return; }
          this.dropCloseArm();
          closeOverlay(props().overlay);
          if (spaces().some(s => s.id === id)) run("space.close", { id, confirmed: true });
        } },
    ];
  }

  colorSwatch(t, selected, token, name, j) {
    return h_flex().id(`swatch-${token}`).size(28).items_center().justify_center()
      .tooltip(name).cursor_pointer().hover(s => s.bg(t.hover))
      .when(j === this.colorAt, el => el.bg(t.selected))
      .on_click(() => this.chooseColor(token))
      .child(h_flex().size(16).items_center().justify_center().bg(markFill(t, token))
        .when(token === selected, el => el.child(icon("check", 11).text_color(t.chrome))));
  }

  // kumi: both color rows under the Color item, each row built exactly as the first row
  // alone was: the second row adds height only, the menu never widens.
  colorRows(t, selected) {
    const row = (colors, offset) => h_flex().h(33).px(6).gap(3).items_center()
      .children(colors.map(([token, name], j) => this.colorSwatch(t, selected, token, name, offset + j)));
    return v_flex().flex_none().children([row(PALETTE, 0), row(PALETTE2, PALETTE.length)]);
  }

  chooseColor(token) {
    const id = this.options.space;
    if (spaces().some(s => s.id === id)) setShared("space.colors", { .../** @type {Record<string, string>} kumi: typed */ (shared("space.colors") ?? {}), [id]: token });
    closeOverlay(props().overlay);
  }

  render(t) {
    const menu = this.options.menu === "space" ? this.spaceItems() : this.machines();
    const selected = shared("space.colors")?.[this.options.space] ?? DEFAULT_COLOR;
    // kumi: square, in its own frame: it is opened with `frame: "none"`.
    const s = sizes();
    return v_flex().id("sheet-side-menu").track_focus(this.focus).w_full().min_h(0).py(4).bg(t.popover).border(1).border_color(t.raised).text_size(s.text)
      .when(Boolean(this.scroll) && menu.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.colors) { this.colors = false; this.colorAt = -1; }
          else closeOverlay(props().overlay);
        } else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          this.at = (this.at + (e.key === "down" ? 1 : menu.length - 1)) % menu.length;
          this.scroll?.scroll_to_item(this.at);
        } else if (this.colors && (e.key === "left" || e.key === "right")) {
          const count = ALL_COLORS.length;
          // kumi: if/else, not nested ternaries.
          const step = e.key === "right" ? 1 : count - 1;
          if (this.colorAt < 0) this.colorAt = e.key === "right" ? 0 : count - 1;
          else this.colorAt = (this.colorAt + step) % count;
        // kumi: a held Enter repeats — the deliberate press arms Close, its repeats must not confirm it.
        } else if (e.key === "enter" && !e.is_held) {
          if (this.colors && this.colorAt >= 0) this.chooseColor(ALL_COLORS[this.colorAt][0]);
          else menu[this.at]?.action(cx);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(menu.flatMap((item, i) => {
        const color = item.label === "Color";
        const row = h_flex().id(`menu-item-${i}`).relative().h(s.row).px(s.pad).gap(9).items_center().flex_none()
          .text_color(t.foreground).when(i === this.at, el => el.bg(t.selected).child(rail(t.accent))).hover(st => st.bg(t.hover)).cursor_pointer()
          .on_click((_e, cx) => {
            this.at = i;
            item.action(cx);
            cx.notify();
          })
          .child(icon(item.icon, 14).text_color(t.muted))
          .child(div().flex_1().truncate().child(item.label))
          .when(Boolean(item.hint), el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 0.5).text_color(i === this.at ? t.muted : t.dim).child(item.hint)))
          .when(item.checked, el => el.child(icon("check", 14).text_color(t.accent)))
          .when(color, el => el.child(icon(`chevron-${this.colors ? "down" : "right"}`, 11).text_color(i === this.at ? t.muted : t.dim)));
        if (item.separated) return [v_flex().flex_none().child(div().my(4).h(1).bg(t.border)).child(row)];
        if (!color || !this.colors) return [row];
        return [row, this.colorRows(t, selected)];
      }));
  }
}

function machinesFromSpaces() {
  const result = new Map([[null, null]]);
  for (const space of spaces()) {
    const name = space.machine ?? null;
    if (!result.get(name) || space.active) result.set(name, space);
  }
  return result;
}
