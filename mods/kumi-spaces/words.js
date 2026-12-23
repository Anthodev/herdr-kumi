// kumi: source for the synced table of Japanese words. Edit here, then run
// `uv run scripts/kanji.py` (a new word needs its drawing) and scripts/sync-eva.sh.
//
// The one place a Japanese word is written. A word is always the translation of the label it
// stands beside (usual katakana for a loanword), so nothing takes a free word: headings, rows and
// plates name their Latin label and get its word from here. An acronym (CPU, RAM, GPU, Git), a
// proper noun, or a label with no short exact translation has no entry, and shows alone.

/** The brand mark: it reads "kumi". */
export const BRAND = "組";

/** By label, in lower case. */
export const WORDS = Object.freeze({
  // Sections
  "spaces": "空間",
  "agents": "代理人",
  "sub-agents": "復代理人",
  "sub-agent": "復代理人",
  "pinned": "ピン留め",
  "sort agents": "並べ替え",
  "files": "ファイル",
  "changes": "変更",
  "search": "検索",
  "replace": "置換",
  "sessions": "セッション",
  "this session": "このセッション",
  "transcripts": "会話記録",
  "terminals": "端末",
  "terminal": "端末",
  "tabs": "タブ",
  "panes": "ペイン",
  "go to": "移動",
  "go to file": "ファイルへ移動",
  "commands": "コマンド",
  "new": "新規",
  "machine": "機械",
  "quota": "割当",
  "quota left": "残量",
  "remaining": "残量",
  "used": "使用量",
  "context": "文脈",
  "history": "履歴",
  "settings": "設定",
  "table of contents": "目次",
  // States
  "needs you": "要応答",
  "done": "完了",
  "run": "実行",
  "working": "作業中",
  "idle": "待機",
  "all clear": "異常なし",
  "error": "エラー",
  "warning": "警告",
  // Empty states
  "no match": "該当なし",
  "no matches": "該当なし",
  "not connected": "未接続",
  "no agents": "代理人なし",
  "no sessions": "セッションなし",
  // Layout settings
  "layout settings": "配置設定",
  "theme": "配色",
  "accent": "強調色",
  "glass": "ガラス",
  "glass opacity": "ガラスの不透明度",
  "follow system": "システムに従う",
  "density": "密度",
  "kanji": "漢字",
  "pane gaps": "ペイン間隔",
  "space marks": "空間の目印",
  "agents by": "並び順",
  "beside name": "名前の横",
  "panels": "パネル",
  "updates": "更新",
  "mode": "モード",
  // Dialogs
  "update": "更新",
  "conflicts": "競合",
  "manual update": "手動更新",
  "new keys": "新規キー",
  "release notes": "リリースノート",
  "edit space": "空間編集",
  "name": "名前",
  "marker": "目印",
  "color": "色",
  "preview": "プレビュー",
  // Sub-agent transcript
  "tool": "ツール",
  "args": "引数",
  "output": "出力",
  "thinking": "思考",
});

/** The Japanese word for a label, "" when it has none. @param {unknown} label */
export function wordFor(label) {
  const key = String(label ?? "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WORDS, key) ? WORDS[key] : "";
}

/** The drawing of a word (scripts/kanji.py), for `svg()`; every mod shares kumi-side's. @param {string} word */
export const wordFile = word => `mods/kumi-side/kanji/${[...word].map(c => c.codePointAt(0).toString(16)).join("-")}.svg`;
