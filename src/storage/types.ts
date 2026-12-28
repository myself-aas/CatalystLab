/** The backend seam. Keys may be relative published paths or absolute HTTP(S) tenant URLs. Cache, metering and selection belong to the decorator/factory. */
export interface AssetStore {
  put(key: string, body: ReadableStream | ArrayBuffer, opts: AssetPutOptions): Promise<void>;
  get(key: string, range?: AssetGetOptions, options?: AssetReadOptions): Promise<AssetGetResult | null>;
  head(key: string, options?: AssetReadOptions): Promise<AssetMetadata | null>;
  /** Count origin objects under a version prefix; when supplied, relative paths must match exactly. */
  countObjects?(prefix: string, expectedPaths?: readonly string[]): Promise<number>;
  deletePrefix(prefix: string): Promise<void>;
}

export interface AssetPutOptions {
  contentType: string;
  /** Optional override for unhashed assets; hashed assets and HTML always use the shared policy. */
  cacheControl?: string;
  lastModified?: string;
}

export interface AssetRange {
  offset: number;
  length?: number;
}

export interface AssetReadOptions {
  ifNoneMatch?: string;
  ifMatch?: string;
  ifModifiedSince?: string;
  ifUnmodifiedSince?: string;
  ifRange?: string;
}

/** The flat range form preserves the original interface; conditions may accompany it. */
export interface AssetGetOptions extends AssetReadOptions {
  offset?: number;
  length?: number;
  range?: AssetRange;
}

export interface AssetReadMetadata {
  etag: string;
  /** Total object size, including on a partial response. */
  size: number;
  contentType?: string;
  cacheControl?: string;
  lastModified?: string;
  status?: 200 | 206 | 304;
  range?: { offset: number; length: number };
}

export interface AssetMetadata extends AssetReadMetadata {
  contentType: string;
  /** Nonzero only when a HEAD fallback had to GET and discard the body. */
  transferredBytes?: number;
}

export interface AssetBody extends AssetReadMetadata {
  body: ReadableStream<Uint8Array>;
  /** Origin bytes, when different from the returned body (e.g. an ignored range). */
  transferredBytes?: number;
}

export interface AssetNotModified extends AssetReadMetadata {
  status: 304;
  body: null;
  transferredBytes?: number;
}

export type AssetGetResult = AssetBody | AssetNotModified;

export type AssetKind = 'asset' | 'html';

export interface AssetEgressLease {
  readonly remainingBytes?: number;
  /** Zero for normal HEAD/304/not-found; a HEAD fallback that GETs and discards must report those bytes. */
  finish(bytes: number): Promise<void>;
}

/** begin atomically admits and counts one origin miss; null means the tenant is capped. */
export interface AssetEgress {
  begin(appId: string, kind: AssetKind, requestedBytes?: number): Promise<AssetEgressLease | null>;
}

export interface AssetTelemetryEvent {
  appId: string;
  kind: AssetKind;
  method: 'get' | 'head';
  outcome: 'hit' | 'miss' | 'blocked';
  range?: AssetRange;
}

export interface AssetTelemetry {
  record(event: AssetTelemetryEvent): void | Promise<void>;
}

/** The Cache API subset needed by the decorator; matches use GET keys even for HEAD. */
export interface AssetCache {
  match(request: string): Response | undefined | null | Promise<Response | undefined | null>;
  put(request: string, response: Response): void | Promise<void>;
  delete?(request: string): boolean | Promise<boolean>;
}

export type AssetFetch = (input: string, init?: RequestInit) => Promise<Response>;
