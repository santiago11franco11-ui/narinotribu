export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<{ success: boolean; results?: T[] }>;
  all<T = Record<string, unknown>>(): Promise<{ success: boolean; results: T[] }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface R2ObjectMeta {
  httpMetadata?: { contentType?: string };
  size: number;
  etag?: string;
}

export interface R2ObjectBody extends R2ObjectMeta {
  body: ReadableStream | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2GetOptions {
  range?: { offset: number; length?: number };
}

export interface R2Bucket {
  head(key: string): Promise<R2ObjectMeta | null>;
  get(key: string, options?: R2GetOptions): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: Fetcher;
  DB?: D1Database;
  MEDIA?: R2Bucket;
  SESSION_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
  ADMIN_PASSCODE?: string;
  GEMINI_API_KEY?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}
