# GridAtlas 202612061920: open a place in Drone View (development preview)

The V9.197 composition (202611222343) byte for byte, plus one module,
`atlas/modules/202612061920-drone-view-handoff.js`, placed after
`vicinity-controls-rescue`. Production (`atlas/current.json`, `STATE.md`,
`atlas/index.html`) is not touched.

What the module adds, and nothing else:

- one line at the foot of every map card (a project, a substation, a searched
  place, an arrival): **Open in Drone View (3D)**, for the card's own point;
- one item in the View menu: **Open this view in Drone View (3D)**, for the
  centre of the map.

There is no new button on the map. A minimised card hides the line with the
rest of its body.

The link is the navigate contract's hand-off address,
`https://code.globalgrid2050.com/explore-code/pilot/?latitude=..&longitude=..&zoom=..&source_app=gridatlas`,
byte-equal to `handoffUrl('pilot', { lat, lon, zoom, node })`
(cosmic@1b975ca3 `tools/explore/theme/gridnav-core.js`; rebuilt from its
published form, not copied). Latitude and longitude carry six decimals. The
zoom is this map's zoom. `node=repd:<reference>` is added only when this page's
own address names that REPD reference and the card prints it. An unknown value
is left out, never written as zero. The module makes no request, stores
nothing and adds no unload listener, so the browser's Back can hand the map
back as it was.

Drone View reads this address from its release that carries `pilot-fuse.js` on
the B04 core. Before that release it reads `latitude` and `longitude` as a
route destination, so try this preview after it.

Both apps draw an illustrative model from public data. Neither is live.

Status: development preview only. It is not promoted, owner acceptance is not
recorded, and it has not been checked on a physical phone.

Checks: `node --test tools/drone-view-handoff/handoff.test.mjs`,
`node tools/proofs/202612061920-drone-view-handoff.proof.mjs`.
