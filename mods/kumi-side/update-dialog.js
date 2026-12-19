// kumi: the update dialog, opened by eva.js's openUpdateDialog() from the Layout panel's Updates
// section (Notes, Details) and by kumi-tabs (`kumi-tabs.update-notes`, a notification's action).
// It shows what kumi-tabs' updater left in shared `kumi.update`: the conflicts with your edits and
// their three ways out, the commands a dev checkout runs by hand, the new keys for keys.json and
// the release notes. It only reads that status and runs kumi-tabs' commands.
import { div } from "gpui-kit";
import { TextView, h_flex, v_flex } from "gpui-base";
import { closeOverlay, notify, props, run, shared } from "herdr";
import { heading, kanji, kanjiOn, label, monoFont, openUpdateDialog, segment, sizes } from "./eva.js";
import { icon } from "./menus.js";
import { UPDATE_STATUS_KEY, checkedLabel, conflictKind, keyGroups, readUpdate, statusLine, updateActions } from "./update-state.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {{ t: Record<string, Color>, s: ReturnType<typeof sizes> }} Draw */

/**
 * The status line's mark and ink by tone; a quiet line has no mark.
 * @param {Record<string, Color>} t
 * @returns {{ mark: Color | null, ink: Color }}
 */
function toneColors(t, tone) {
  if (tone === "busy") return { mark: t.working, ink: t.muted };
  if (tone === "news") return { mark: t.accent, ink: t.foreground };
  if (tone === "done") return { mark: t.done, ink: t.foreground };
  if (tone === "alert") return { mark: t.blocked, ink: t.foreground };
  return { mark: null, ink: t.muted };
}

/** @param {Draw} v @param {Color} ink */
function statusPart(v, p, ink) {
  const el = div().text_size(v.s.mono).text_color(ink);
  if ("mono" in p) return el.flex_none().font_family(monoFont()).child(p.mono);
  return el.min_w(0).truncate().child(p.text);
}

/**
 * The updater's status on one line: a mark in its tone's color (breathing while kumi-tabs works),
 * the text with versions and counts in the terminal font, and when the last check ran.
 * @param {Draw} v
 */
export function statusView(v, u, id) {
  const { t, s } = v;
  const line = statusLine(u);
  const { mark, ink } = toneColors(t, line.tone);
  const checked = u.state === "idle" ? checkedLabel(u.checkedAt) : "";
  return h_flex().id(id).flex_none().h(s.row - 2).gap(6).items_center().tooltip(line.text)
    .when(Boolean(mark), el => el.child(div().flex_none().size(5).bg(mark)
      .when(line.tone === "busy", e => e.loop("opacity", { from: 0.4, to: 1, period: 2000 }))))
    .child(h_flex().flex_1().min_w(0).gap(4).items_center().children(line.parts.map(p => statusPart(v, p, ink))))
    .when(Boolean(checked), el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1)
      .text_color(t.dim).child(checked)));
}

/** Runs an Updates button: a kumi-tabs command, or this dialog for Notes and Details. */
function runAction(action) {
  if (action.command) run(action.command);
  else openUpdateDialog();
}

/**
 * The Updates buttons as segments, Update (the one that changes Kumi) in the accent. `only`
 * keeps the ids it names.
 * @param {Draw} v
 * @param {string[]} [only]
 */
export function actionButtons(v, u, prefix, only) {
  const { t, s } = v;
  return updateActions(u).filter(a => !only || only.includes(a.id)).map(a =>
    segment(t, a.label, false, s.row - 8).id(`${prefix}-${a.id}`)
      .when(a.id === "apply", el => el.text_color(t.accent))
      .on_click(() => runAction(a)));
}

/** Release notes come from the network: only their https links open, in the browser. */
function openLink(url, cx) {
  if (/^https:\/\//i.test(url)) cx.open_url(url);
}

export class UpdateDialog {
  close() { closeOverlay(props().overlay); }

  /** @param {Draw} v */
  button(v, id, text, action) {
    return segment(v.t, text, false, v.s.row - 8).id(`update-${id}`).on_click(action);
  }

  /** A block's title: its label, then its kanji when they are on. @param {Draw} v */
  title(v, text, jp) {
    const { t, s } = v;
    return h_flex().flex_none().gap(6).items_center().child(label(text, t.muted, s.label))
      .when(kanjiOn(), el => el.child(kanji(jp, t.dim, s.label)));
  }

  /** @param {Draw} v */
  note(v, text) {
    const { t, s } = v;
    return div().flex_none().text_size(s.mono - 1).line_height(`${s.mono + 4}px`).text_color(t.dim).child(text);
  }

  /** A framed block of lines in the terminal font: paths, commands, keys. @param {Draw} v */
  frame(v) {
    const { t, s } = v;
    return v_flex().flex_none().px(8).py(6).gap(3).border(1).border_color(t.border).bg(t.chrome)
      .font_family(monoFont()).text_size(s.mono);
  }

  copy(cx, text) {
    cx.write_to_clipboard(text);
    notify({ title: "Commands copied to the clipboard", level: "success", timeout: 4000 });
  }

  /** @param {Draw} v */
  head(v, installed) {
    const { t, s } = v;
    return h_flex().flex_none().h(s.sec).pl(s.pad).pr(6).gap(6).items_center().border_b(1).border_color(t.border)
      .child(heading(t, "Update", "更新")).child(div().flex_1())
      .when(Boolean(installed), el => el.child(div().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(`v${installed}`)))
      .child(h_flex().id("update-close").size(s.row - 6).items_center().justify_center().text_color(t.dim)
        .hover(st => st.text_color(t.foreground)).cursor_pointer().tooltip("Close")
        .on_click(() => this.close()).child(icon("x", 13)));
  }

  /** @param {Draw} v */
  error(v, text) {
    const { t, s } = v;
    return v_flex().flex_none().gap(s.gap).child(this.title(v, "Error", "異常"))
      .child(div().flex_none().text_size(s.mono).text_color(t.foreground).child(text));
  }

  // Nothing was changed: kumi-tabs stops an update that meets an edit of yours. Replace my edits
  // updates anyway, your files kept in a backup; an agent can merge them; Later leaves it.
  /** @param {Draw} v */
  conflicts(v, conflicts) {
    const { t, s } = v;
    const rows = conflicts.map((c, i) => h_flex().id(`update-conflict-${i}`).flex_none().gap(8).items_center().tooltip(c.path)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.path))
      .when(Boolean(c.kind), el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1)
        .text_color(t.dim).child(conflictKind(c.kind)))));
    const ways = h_flex().flex_none().gap(4).items_center()
      .child(this.button(v, "replace-edits", "Replace my edits", () => run("kumi-tabs.update-replace-edits")))
      .child(this.button(v, "ask-agent", "Ask an agent", () => { run("kumi-tabs.update-ask-agent"); this.close(); }))
      .child(this.button(v, "later", "Later", () => this.close()));
    return v_flex().flex_none().gap(s.gap)
      .child(this.title(v, "Conflicts", "衝突"))
      .child(this.note(v, "This update changes files you edited, so nothing was changed. Replace my edits updates them and keeps yours in a backup; an agent can merge them instead."))
      .child(this.frame(v).children(rows))
      .child(ways);
  }

  /** @param {Draw} v */
  manual(v, commands) {
    const { t, s } = v;
    // An empty line keeps its height.
    const lines = commands.split("\n").map(text => div().text_color(t.foreground).child(text || " "));
    return v_flex().flex_none().gap(s.gap)
      .child(this.title(v, "Manual update", "手動"))
      .child(this.note(v, "Kumi doesn't change a checkout on a branch, with local changes or new commits. Run these in it:"))
      .child(this.frame(v).children(lines))
      .child(h_flex().flex_none().child(this.button(v, "copy", "Copy", (_e, cx) => this.copy(cx, commands))));
  }

  /** @param {Draw} v */
  keys(v, newKeys) {
    const { t, s } = v;
    const groups = keyGroups(newKeys).map(g => v_flex().flex_none().gap(2)
      .when(Boolean(g.section), el => el.child(div().text_size(s.mono - 1).text_color(t.dim).child(g.section)))
      .children(g.keys.map(k => h_flex().flex_none().gap(10).items_center()
        .child(div().flex_none().min_w(s.mono * 9).text_color(t.foreground).child(k.key))
        .child(div().min_w(0).truncate().text_color(t.muted).child(k.action)))));
    return v_flex().flex_none().gap(s.gap)
      .child(this.title(v, "New keys", "鍵"))
      .child(this.note(v, "Kumi doesn't edit your keys.json: add these to it."))
      .child(this.frame(v).gap(s.gap).children(groups));
  }

  /** Each version's notes under its number, newest as kumi-tabs gives them, air between versions. @param {Draw} v */
  notes(v, notes) {
    const { t, s } = v;
    const versions = notes.map(n => v_flex().flex_none().gap(4)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_semibold().text_color(t.foreground).child(n.version))
        .child(div().flex_1().h(1).bg(t.border)))
      .child(div().flex_none().text_size(s.text - 1).text_color(t.foreground)
        .child(TextView.markdown(`update-notes-${n.version}`, n.markdown).raw_html(false).selectable(true)
          .on_link_click((url, cx) => openLink(url, cx)))));
    return v_flex().flex_none().gap(s.gap)
      .child(this.title(v, "Release notes", "変更"))
      .child(v_flex().flex_none().gap(s.row2).children(versions));
  }

  /** @param {Draw} v */
  body(v, u) {
    const { s } = v;
    const blocks = [statusView(v, u, "update-dialog-status")];
    if (u.error) blocks.push(this.error(v, u.error));
    if (u.conflicts.length > 0) blocks.push(this.conflicts(v, u.conflicts));
    if (u.manual) blocks.push(this.manual(v, u.manual));
    if (u.newKeys.length > 0) blocks.push(this.keys(v, u.newKeys));
    blocks.push(u.notes.length > 0 ? this.notes(v, u.notes) : this.note(v, "No release notes yet."));
    return v_flex().id("update-body").flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().flex_none().px(s.pad + 4).pt(s.pad).pb(s.pad + 2).gap(s.row2).children(blocks));
  }

  /** Update and Undo, when kumi-tabs offers them. @param {Draw} v */
  foot(v, u) {
    const buttons = actionButtons(v, u, "update-dialog", ["apply", "undo"]);
    if (buttons.length === 0) return null;
    return h_flex().flex_none().h(v.s.row + 6).px(v.s.pad).gap(4).items_center().justify_end()
      .border_t(1).border_color(v.t.border).children(buttons);
  }

  /** @param {Record<string, Color>} t */
  render(t) {
    const v = { t, s: sizes() };
    const u = readUpdate(shared(UPDATE_STATUS_KEY));
    const foot = this.foot(v, u);
    return v_flex().id("kumi-update").size_full().bg(t.popover).border(1).border_color(t.raised)
      .text_size(v.s.text).text_color(t.foreground)
      .child(this.head(v, u.installed)).child(this.body(v, u)).when(Boolean(foot), el => el.child(foot));
  }
}
