// From Herdr Roundup's roundup-preview 0.12.0; see licenses/.
// kumi: renamed kumi-preview throughout (asset paths, the menu's overlay, element ids, the cache
// folder data/kumi-preview/, and the shared keys kumi-files writes: kumi-preview.open.v3,
// .moved.v2, .opening, .float), so this window and an installed roundup-preview's never share
// a record. In the floating window a selection in rendered Markdown keeps the keyboard and is
// copied with Ctrl+C (preview.js, viewers/markdown.js).
// kumi-preview: one file shown by the viewer for its kind, opened in a tab or a split
// by kumi-files. Each copy draws the part its props.part names:
//   preview  the file (preview.js); the default
//   menu     the preview's ⋯ popup (menu.js)
//
// Roundup's roundup-preview is from gsydler/herdr-cria `file-preview` (the `cria-file-preview`
// mod) at 82ce1eb, Apache-2.0. Roundup renamed it throughout (asset paths, the menu's
// overlay, the cache folder, the shared keys) and added the floating window
// (preview.js with props.float: Open in tab, Close, Esc; open-file.js's FLOAT and floatSpec;
// close.svg, to-tab.svg). See licenses/herdr-roundup-THIRD_PARTY_NOTICES.md.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Preview } from "./preview.js";
import { FileMenu } from "./menu.js";

const PARTS = { preview: Preview, menu: FileMenu };

export default class FilePreview extends View {
  init(initial, cx) {
    this.part = new (PARTS[props()?.part] ?? Preview)();
    this.part.init(initial, cx);
  }

  render(cx) { return this.part.render(cx); }

  close(cx) { return this.part.close?.(cx); }
}
