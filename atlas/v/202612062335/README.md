# GridAtlas 202612062335: V9.216 plus custom domain base path plus Drone View hand-off plus card sheet above the dock

Development preview. The V9.216 composition of preview 202612040127 (the
owner's preferred preview: 19 cartridges and 53 runtime dependency pins) byte
for byte, plus three modules:

- `atlas/modules/202612060240-base-path.js`, straight after
  `streaming-parquet-bridge`, exactly as in live generation 202612061623. It
  works out one base from `location.pathname` and rewrites only the
  `https://ventusltd.github.io/gridatlas/` prefix in fetch, XMLHttpRequest and
  the shared DuckDB SQL, so the overlays (Lightning REPD rows, Offtakers) and
  REPD search read their data at gridatlas.globalgrid2050.com as well as at
  ventusltd.github.io/gridatlas/. On the old address it changes nothing.
- `atlas/modules/202612061920-drone-view-handoff.js` (pull request 174), last,
  after `g203-compact-panel`: "Open in Drone View (3D)" on map cards (as "3D"
  in the card's own bar) and "Open this view in Drone View (3D)" in the View
  menu. Its record is 202612061920's with only its anchor moved from
  `vicinity-controls-rescue` (last in V9.197) to `g203-compact-panel` (last in
  V9.216). The lines it joins in the menu, card and deep-link code are present
  in this composition's cartridges; the proof checks them.
- `atlas/modules/202612062335-sheet-above-dock.js` (cut here), last. On a phone a map
  card docks to the bottom as a sheet and arrives minimised to its bar; V9.216's
  compact dock (SATNAV / GRID / SUBS / LAYERS) is drawn over that bar, so in
  preview 202612062305 the bar's "3D" could be seen but not tapped. This module
  reserves the dock's height as a bottom inset for the sheet (measured from the
  dock's top edge, plus 6 px), so the sheet sits on top of the dock. The dock is
  not moved, hidden or shrunk; without a dock nothing changes.

Built from `atlas/manifests/202612040127-composition.json` with the three
records inserted; the pinned `current.json` is that manifest through
`deriveCurrent` and `rerootForPreview` (tools/release/lib.mjs), which is what
`tools/release/release-generation.mjs` checks. Proof:
`tools/proofs/202612062335-sheet-above-dock.proof.mjs`.

Not production: atlas/current.json is unchanged. Owner acceptance is not
recorded. Checking on a physical iPhone in Safari is still to do.
