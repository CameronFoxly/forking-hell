import { RANKED_RULES } from '../src/ranked-rules';

const utf8 = new TextEncoder();
export type StoredCheckpoint = { codec: 'identity' | 'gzip-base64'; data: string; decodedBytes: number; sha256: string };

export async function digest(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? utf8.encode(value) : value;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function strictJson(source: string): unknown {
  const value: unknown = JSON.parse(source);
  const stack: { keys: Set<string> | null; key: boolean }[] = [];
  for (let i = 0; i < source.length; i++) {
    const c = source[i], top = stack.at(-1);
    if (c === '"') {
      const start = i++;
      for (; i < source.length; i++) {
        if (source[i] === '\\') i++;
        else if (source[i] === '"') break;
      }
      if (top?.keys && top.key) {
        const key: string = JSON.parse(source.slice(start, i + 1));
        if (top.keys.has(key)) throw new Error('Duplicate JSON member');
        top.keys.add(key); top.key = false;
      }
    } else if (c === '{' || c === '[') {
      if (stack.length === 16) throw new Error('JSON nesting limit exceeded');
      stack.push({ keys: c === '{' ? new Set() : null, key: true });
    } else if (c === '}' || c === ']') stack.pop();
    else if (c === ',' && top?.keys) top.key = true;
  }
  return value;
}

export async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > limit) { await reader.cancel(); throw new Error('Decoded byte limit exceeded'); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const bytes of chunks) { result.set(bytes, offset); offset += bytes.length; }
  return result;
}

function bytesStream(bytes: Uint8Array<ArrayBuffer>): ReadableStream<BufferSource> {
  return new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export async function packCheckpoint(source: string, codec: StoredCheckpoint['codec']): Promise<StoredCheckpoint> {
  const bytes = utf8.encode(source);
  if (bytes.length > RANKED_RULES.checkpointBytes) throw new Error('Checkpoint capacity exceeded');
  const data = codec === 'identity' ? source :
    base64(await boundedBytes(bytesStream(bytes).pipeThrough(new CompressionStream('gzip')), RANKED_RULES.checkpointBytes * 2));
  return { codec, data, decodedBytes: bytes.length, sha256: await digest(bytes) };
}

export async function unpackCheckpoint(stored: StoredCheckpoint): Promise<string> {
  if (!Number.isSafeInteger(stored.decodedBytes) || stored.decodedBytes < 0 ||
    stored.decodedBytes > RANKED_RULES.checkpointBytes || stored.data.length > RANKED_RULES.checkpointBytes * 2) {
    throw new Error('Invalid checkpoint byte envelope');
  }
  let bytes: Uint8Array;
  if (stored.codec === 'identity') bytes = utf8.encode(stored.data);
  else if (stored.codec === 'gzip-base64') {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(stored.data)) throw new Error('Invalid checkpoint encoding');
    bytes = await boundedBytes(bytesStream(Uint8Array.from(atob(stored.data), char => char.charCodeAt(0)))
      .pipeThrough(new DecompressionStream('gzip')), stored.decodedBytes);
  } else throw new Error('Unsupported checkpoint encoding');
  if (bytes.length !== stored.decodedBytes || await digest(bytes) !== stored.sha256) throw new Error('Checkpoint integrity mismatch');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
