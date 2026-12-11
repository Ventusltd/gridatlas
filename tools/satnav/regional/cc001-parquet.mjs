// SPDX-License-Identifier: Apache-2.0
const COLUMNS = [
  'crs', 'tile_i', 'tile_j', 'record_type', 'osm_id', 'source_ordinal',
  'record_json', 'geometric', 'primary_owner'
];
const MAX_ROWS = 100_000n;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
const PAR1 = 0x50415231;
let dependencies;

function loadDependencies() {
  const node = typeof process !== 'undefined' && Boolean(process.versions?.node);
  dependencies ??= Promise.all(node ? [
    import('hyparquet'), import('fzstd')
  ] : [
    import('https://cdn.jsdelivr.net/npm/hyparquet@1.35.0/+esm'),
    import('https://cdn.jsdelivr.net/npm/fzstd@0.1.1/esm/index.mjs')
  ]).catch(error => {
    dependencies = undefined;
    throw error;
  });
  return dependencies;
}

export async function decodeCc001Parquet(bytes, { signal } = {}) {
  signal?.throwIfAborted();
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) throw new Error('CC-001 invalid Parquet bytes');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== PAR1 || view.getUint32(bytes.length - 4) !== PAR1) {
    throw new Error('CC-001 invalid Parquet magic');
  }
  const [{ parquetMetadata, parquetReadObjects }, { decompress }] = await loadDependencies();
  signal?.throwIfAborted();
  const file = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const metadata = parquetMetadata(file);
  if (metadata.num_rows < 1n || metadata.num_rows > MAX_ROWS
    || metadata.schema.length !== COLUMNS.length + 1
    || !COLUMNS.every((name, index) => metadata.schema[index + 1].name === name)) {
    throw new Error('CC-001 unexpected Parquet columns or row count');
  }
  let expanded = 0n;
  for (const group of metadata.row_groups) {
    for (const column of group.columns) {
      const chunk = column.meta_data;
      if (chunk?.codec !== 'ZSTD' || chunk.total_uncompressed_size <= 0n) {
        throw new Error('CC-001 unexpected Parquet codec or chunk size');
      }
      expanded += chunk.total_uncompressed_size;
    }
  }
  if (expanded > BigInt(MAX_EXPANDED_BYTES)) throw new Error('CC-001 Parquet expansion budget exceeded');
  const records = await parquetReadObjects({
    file, metadata, columns: COLUMNS, compressors: {
      ZSTD(compressed, uncompressedSize) {
        signal?.throwIfAborted();
        if (!Number.isSafeInteger(uncompressedSize) || uncompressedSize < 1 || uncompressedSize > MAX_EXPANDED_BYTES) {
          throw new Error('CC-001 invalid ZSTD decompression size');
        }
        return decompress(compressed, new Uint8Array(uncompressedSize));
      }
    }
  });
  signal?.throwIfAborted();
  if (BigInt(records.length) !== metadata.num_rows) throw new Error('CC-001 Parquet row count mismatch');
  return records;
}
