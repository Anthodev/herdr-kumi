# Third-party licenses

Kumi itself is under the [MIT License](../LICENSE). These parts come from other projects and keep their own licenses.

| Origin | What Kumi uses | License | Files |
| --- | --- | --- | --- |
| [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) at `4201bca` | The base layout, tab and pane headers, sidebar chrome, machine-stats row and card, and nine mods cloned into Kumi as `kumi-hide-names`, `kumi-toast-names`, `kumi-pane-menu`, `kumi-machine-stats`, `kumi-project-search`, `kumi-go-to`, `kumi-go-to-file`, `kumi-editor-links` and `kumi-file-editor` | Apache-2.0 | [`herdr-powertools-LICENSE`](herdr-powertools-LICENSE), [`herdr-powertools-NOTICE`](herdr-powertools-NOTICE), and each clone folder's own `LICENSE` and `NOTICE` (e.g. [`../mods/kumi-hide-names/LICENSE`](../mods/kumi-hide-names/LICENSE), [`../mods/kumi-hide-names/NOTICE`](../mods/kumi-hide-names/NOTICE)) |
| [Herdr Roundup](https://github.com/carstenlucke/herdr-roundup) | The spaces, agents, files and preview mods, the context meter | Apache-2.0 | [`herdr-roundup-LICENSE`](herdr-roundup-LICENSE), [`herdr-roundup-THIRD_PARTY_NOTICES.md`](herdr-roundup-THIRD_PARTY_NOTICES.md) |
| [herdr-cria](https://github.com/gsydler/herdr-cria) | The file preview (`kumi-preview`), through Roundup's `roundup-preview` (its `file-preview` mod at `82ce1eb`; herdr-cria ships no NOTICE file) | Apache-2.0 | [`herdr-roundup-LICENSE`](herdr-roundup-LICENSE) (the same Apache-2.0 text), [`herdr-roundup-THIRD_PARTY_NOTICES.md`](herdr-roundup-THIRD_PARTY_NOTICES.md) |
| [Orca for Herdr](https://github.com/VladTemp27/herdr-orca) | Panes under each space, status-bar quotas, sub-agent trees | Apache-2.0 | [`herdr-orca-LICENSE`](herdr-orca-LICENSE), [`herdr-orca-NOTICE`](herdr-orca-NOTICE) |
| [Herdr Mods](https://github.com/munza/herdr-mods) | Better Sidebar, through Orca | Apache-2.0 | [`herdr-mods-LICENSE`](herdr-mods-LICENSE), [`herdr-mods-NOTICE`](herdr-mods-NOTICE) |
| [Lucide](https://lucide.dev) (`lucide-static` 1.94.0) | The icons in `mods/kumi-side/icons/lucide/`, offered by the Panels dialog's icon picker, and the copy icon of `kumi-preview` | ISC; MIT for the icons derived from Feather | [`lucide-LICENSE`](lucide-LICENSE) (also kept beside the icons as [`../mods/kumi-side/icons/lucide/LICENSE`](../mods/kumi-side/icons/lucide/LICENSE)) |
