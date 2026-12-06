# GridAtlas 202612061623: custom domain base path

The V9.197 composition (202611222343) byte for byte, plus one module,
`atlas/modules/202612060240-base-path.js`, placed straight after
`streaming-parquet-bridge`. Promoted unchanged from development preview
202612060240.

The module works out one base from `location.pathname`: origin + `/gridatlas/`
under that prefix, otherwise origin + `/`. It then rewrites only the
`https://ventusltd.github.io/gridatlas/` prefix in fetch, XMLHttpRequest and
the shared DuckDB SQL, and sends same-origin `/uk_renewables_pipeline/`
requests to globalgrid2050.com. On ventusltd.github.io/gridatlas/ every rewrite
is the identity.

Status: prepared as a draft pull request; the owner merges. Owner acceptance
is not recorded. Checking on a physical iPhone in Safari is still to do.
