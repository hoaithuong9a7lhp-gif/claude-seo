/** In-memory stand-ins for R2 and Queues used by integration tests. */

export class MemoryR2 {
  objects = new Map<string, { body: Uint8Array; contentType?: string }>();

  async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: { httpMetadata?: { contentType?: string } }) {
    const body = typeof value === "string" ? new TextEncoder().encode(value) : value instanceof Uint8Array ? value : new Uint8Array(value);
    this.objects.set(key, { body, contentType: opts?.httpMetadata?.contentType });
    return { key, size: body.byteLength };
  }

  async get(key: string) {
    const o = this.objects.get(key);
    if (!o) return null;
    return {
      key,
      size: o.body.byteLength,
      httpMetadata: { contentType: o.contentType },
      body: new Blob([o.body as Uint8Array<ArrayBuffer>]).stream(),
      arrayBuffer: async () => o.body.buffer.slice(o.body.byteOffset, o.body.byteOffset + o.body.byteLength),
      writeHttpMetadata: (h: Headers) => {
        if (o.contentType) h.set("content-type", o.contentType);
      },
      httpEtag: `"${key}"`,
    };
  }

  async head(key: string) {
    const o = this.objects.get(key);
    return o ? { key, size: o.body.byteLength } : null;
  }

  async delete(key: string | string[]) {
    for (const k of Array.isArray(key) ? key : [key]) this.objects.delete(k);
  }
}

export class MemoryQueue<T = unknown> {
  messages: T[] = [];
  async send(message: T) {
    this.messages.push(message);
  }
  async sendBatch(batch: { body: T }[]) {
    for (const m of batch) this.messages.push(m.body);
  }
}
