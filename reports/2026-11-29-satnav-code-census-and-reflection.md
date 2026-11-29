> Mirror of [canonical diary](https://github.com/Ventusltd/neural-link-between-agents/blob/fc33b5979a00d0c75d80f13671a17ae82642e00d/SESSIONS/SATNAV/2026-11-29-CODE-CENSUS-AND-REFLECTION.md).

# Ventus SatNav — code census and reflection
29 November 2026 | Documentary milestone, not a new work order

Parent: [First live physical field test](https://github.com/Ventusltd/neural-link-between-agents/blob/97ac4b7ece99097d31c9555611205d581b043539/SESSIONS/SATNAV/2026-11-29-FIRST-LIVE-FIELD-TEST.md).

## How long is the combined SatNav code?

The owner-tested GridAtlas composition is [satnav-road-to-field-202611281800](https://github.com/Ventusltd/gridatlas/tree/main/atlas/v/satnav-road-to-field-202611281800). The following source files were retrieved through GitHub and counted as physical lines (including comments and blank lines, excluding a final empty split caused by a terminal newline).

| GridAtlas module (under atlas/modules/) | Physical lines | Git blob |
| --- | ---: | --- |
| 202611281800-satnav-waypoint-map.js | 478 | f965563e512aeb203ce5da6d3ef21c3cfa5d5aa5 |
| 202611281255-satnav-field-compass.js | 147 | 79932671eb52131b50c681d110054fe5742cf3f0 |
| 202611281725-satnav-field-survey.js | 171 | d11ea64ba95899381657f7a16eddb5473a823605 |
| 202611281340-satnav-walk-saved-plan.js | 69 | 5d99674faff9e7dd8adfc9b12455747f6295be35 |
| 202611281725-satnav-layout-import.js | 167 | 8c95a050451b3d5da716e2153a52850272c9a723 |
| 202611281800-satnav-gate-walk.js | 287 | f5c14a55d8af5b5efa7340495c80d3d8fbf401e0 |
| 202611281342-satnav-layers.js | 60 | 6cf5a542ec457d17d8e066b7b7f71dc59806d0c3 |
| Dedicated SatNav subtotal | 1,379 | |
| 202611242030-satnav-origin-focus.js | 169 | 016d61536430e4d08b082d7c92713e219844532c |
| 202611222000-vicinity-entry.js | 28 | 7a2e7b36ec2202f130dcc0b3d09e45ee5b2c4ee1 |
| 202611222343-vicinity-controls-rescue.js | 131 | 1ec6d6807561950e8e203199461b69864186250c |
| Vicinity subtotal | 328 | |
| Combined live composition modules | 1,707 | |

Standalone [SatNav repository snapshot](https://github.com/Ventusltd/satnav/tree/cb7a0dc1b6b6594205246ff591d531ca4e7decd5), with preview prefix preview/9698781539e549deaa6ecaa4a2b34610c1f9fd29/:

| File | Physical lines |
| --- | ---: |
| nav/app.mjs | 63 |
| nav/compass.mjs | 18 |
| nav/index.html | 10 |
| nav/place.mjs | 27 |
| Original navigation prototype subtotal | 118 |
| vendor/grid-distance-maths/src/geodesy.mjs | 410 |
| scope/index.html (repository root) | 63 |
| .github/workflows/public-scope.yml | 188 |
| .github/workflows/public-scope-served.yml | 84 |
| Standalone repository measured subtotal | 863 |

GridAtlas composition loader: atlas/v/satnav-road-to-field-202611281800/index.html, 124 lines, Git blob aeb2936aae54c82d1a7f216924d58eaa771bae4d.

**Combined measured total: 2,694 physical source lines = 1,707 + 863 + 124.** Of those, 272 are CI workflow lines and 410 are reused geographical mathematics. This is a scoped sum of selected files, not a deduplicated code estate or full runtime dependency census. The count includes both the standalone prototype and the GridAtlas composition, so it is not a claim that all 2,694 lines are executing simultaneously. Historical versions, unmerged branches, wider GridAtlas shell and cartridges, data, external libraries and other test suites are excluded. Compact HTML/JS line counts are formatting-dependent. The release manifest identified the modules; served bytes and dependency closure were not independently verified in this census.

## Why does this feel extraordinary when Google Maps already exists?

Google Maps already solves general navigation exceptionally well. The achievement here is not inventing GPS, mapping or navigation, nor replacing Google Maps. It is the experience of physically interacting with a specialised engineering instrument that the owner commissioned, directed and developed through AI agents.

Ventus has spent more than two decades working with cables and electrical infrastructure. The owner is now able to explore that infrastructure digitally and physically through a software ecosystem of his own design. The field test on 29 November demonstrated owner-reported iPhone Safari direct-to-pin guidance and an arrival display, connecting a digital geographical target to the physical world.

A general navigation application helps a person reach a destination. The ambition of Ventus SatNav is to reach a selected infrastructure asset, investigate the surrounding electrical network, record site observations, survey potential cable routes and ultimately carry reviewed geographical evidence into engineering models and financial screening. Those downstream integrations are future objectives, not proven capabilities of the tested release.

The approximately 2,700 measured lines are particularly interesting because their value arises from composition: existing geographical mathematics, infrastructure layers, map rendering, navigation state, field guidance and the surrounding software estate can be assembled into a useful instrument without recreating every dependency. The value is in reuse and the successful interaction with the real world, not in a raw line count.

The next architectural step is to preserve the distinction between satellite positioning and network-dependent maps and imagery. An offline project-area pack may eventually permit field use with no mobile connection, subject to licensing, storage and device testing. Offline operation, automatic gate crossing, independently measured accuracy and survey-grade suitability remain unverified. Phone GPS is not a substitute for approved surveys or safe excavation procedures.

## Cross-estate references
- [SatNav](https://github.com/Ventusltd/satnav): standalone prototype and field navigation ownership.
- [GridAtlas](https://github.com/Ventusltd/gridatlas): immutable tested composition and mapped infrastructure.
- [Spiders](https://github.com/Ventusltd/spiders): proposed source-backed lineage between modules, reused mathematics, composition manifest and observations; do not equate a reference with an executed dependency.
- [CVAA](https://github.com/Ventusltd/cvaa): preserve scoped census methodology, immutable source identities, no double counting or inflation of evidence, and the distinction between simulated and physical tests.

No runtime changes, new vaccines, agent assignments, graph changes or release promotions are authorised by this documentary entry.
