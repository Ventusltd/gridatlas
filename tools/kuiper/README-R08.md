# KUIPER-R08 — Source catalogue handover

Source commit: `65e795c606e60a9811b6a079354c15e8199f05fc`. Canonical tree: `c0fdc62f4734a943e09eaf76bfe58300cb12f169`. Evidence: V9.217 generation 202612040240. This is an additive developer tool, not a GridAtlas runtime cartridge. No production modification.

## Reproduction

Run the fixture with Node.js from the repository root:

```sh
node --input-type=module -e 'import {catalogue,selfTest} from "./tools/kuiper/source-catalogue.mjs"; console.log(selfTest(catalogue))'
```

For the real snapshot, obtain the immutable commit object with GitHub's Git commits endpoint, retrieve its tree SHA recursively, and retrieve the composition manifest at the source commit. Pass parsed tree JSON, manifest JSON, repository-relative manifest path, source commit SHA, and canonical tree SHA to catalogue(). Save JSON.stringify(result,null,2) plus one newline. Verify the manifest blob independently against the tree; the catalogue records its identifier but does not hash the JSON input.

## Exact source excerpts and commentary

| Source | Engineering commentary |
|---|---|
| `if(!/^[a-f0-9]{40}$/.test(sourceCommit))fail("immutable commit required");` | Require a concrete Git SHA rather than main or a moving branch. This check is format validation; the caller must establish provenance from the commit API. |
| `if(!tree&#124;&#124;tree.truncated!==false&#124;&#124;!Array.isArray(tree.tree))fail("complete recursive tree required");` | Reject incomplete tree snapshots so a missing pin cannot be confused with omitted API results. |
| `if(!/^[a-f0-9]{40}$/.test(expectedTreeSha)&#124;&#124;tree.sha!==expectedTreeSha)fail("tree identity mismatch");` | Use the commit object’s tree SHA, not the commit SHA itself; the two objects have distinct Git identities. |
| `if(entry.type!=="blob")continue;` | Only blobs represent source/data file objects; directories and submodule commits are excluded. |
| `blobs.set(entry.path,entry);` | Index by repository-relative path once, preserving distinct paths even when identical blob content is shared. |
| `if(!blobs.has(manifestPath))fail("manifest missing");` | The selected composition manifest must belong to the tree, not just be an arbitrary external JSON document. The caller must retrieve its exact blob. |
| `const ids=new Set(),pins=new Map(),edges=[];` | Separate cartridge identity, unique file paths and declared dependency relationships; a file may have multiple roles. |
| `if(blob.mode!=="100644"&&blob.mode!=="100755")fail("pin is not regular file: "+path);` | Prevent symbolic links from masquerading as content-pinned runtime assets. |
| `if(bytes!==undefined&&bytes!==blob.size)fail("pin size mismatch: "+path);` | When the manifest declares bytes, validate the integer against Git tree metadata. This does not verify the SHA-256 digest. |
| `if(pins.has(path)&&pins.get(path)!==hash)fail("conflicting hashes: "+path);` | Reject inconsistent declarations instead of choosing one silently. |
| `pins.set(path,hash);` | Store each pinned path once; the separate edge records preserve the declaring role. |
| `edges.push({from:manifestPath,to:path,role,owner,declared_sha256:hash});` | Represent the composition-to-file declaration explicitly. This is not a proven import or execution dependency. |
| `ids.add(c.id);pin("atlas/"+c.path.slice(2),c.sha256,c.bytes,"cartridge",c.id);` | Resolve the manifest’s atlas-relative cartridge paths to repository paths, preserving the cartridge ID as owner. |
| `dependencyPaths.add(d.path);pin(d.path,d.sha256,d.bytes,"runtime-dependency",null);` | Runtime dependency paths are already root-relative. Duplicate declarations within this list are rejected before indexing. |
| `const compare=(a,b)=>a<b?-1:a>b?1:0;` | Use deterministic lexical ordering rather than locale-dependent collation. The reversed-input fixture verifies stable output. |
| `declared_sha256:pins.get(x.path)??null` | A null digest identifies a selected but not declared-pinned file. It is not evidence that the file runs. |
| `return passed;` | Return only the number of completed checks. An exception aborts the test and prevents a false success report. |

## Verification

21 in-memory regression checks passed on independently retrieved committed JavaScript in a V8 isolate. Regeneration using the canonical tree and independently retrieved manifest was byte-identical to the committed evidence. 1,729 repository blobs, 484 selected source/support/test/manifest entries, 19 cartridge declarations, 53 runtime dependency declarations, 72 unique pinned paths. Node CLI execution and CI have not been performed. The inherited Chromium/WebKit green results refer to the original source, not this tooling branch.

## Limits and next step

No parsed call graph, per-function line catalogue, cross-repository index, independent recomputation of each SHA-256, complete 1,000-line substantive commentary, or runtime acceptance is claimed. The next engineering fragment should extract function boundaries with a proper JS parser and attach separately reviewed line-level explanations to the exact blob identity. Keep historical and runtime files distinct. No milestone or publication advancement.

Signed: ChatGPT — GPT-6.2, CC-001 / Course of Time.
