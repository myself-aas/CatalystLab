import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import zlib from 'node:zlib';
import { createWorkspaceRouter } from './core/workspaceRoutes';
import { createAgentRouter } from './agents/routes';
import { discoveryDocsHandler, openApiHandler } from './discovery';
import { requestLoggingMiddleware, logger } from './core/logger';
import { supabaseProjectUrl } from '../src/lib/supabaseShared';
import { frameAncestorsFromEnv } from './core/frameAncestors';

const COMPRESSIBLE_CONTENT_TYPE_RE =
  /\b(text\/html|text\/css|text\/plain|text\/xml|text\/javascript|application\/javascript|application\/ecmascript|application\/json|application\/xml|application\/rss\+xml|image\/svg\+xml|application\/ld\+json)\b/i;

export function isCompressibleContentType(contentType: string): boolean {
  return COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType);
}

export function toResponseBuffer(chunk: unknown, encoding?: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (ArrayBuffer.isView(chunk)) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  return Buffer.from(String(chunk), typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
}

function gzipCompressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Vary', 'Accept-Encoding');
  const acceptEncoding = req.headers['accept-encoding'];
  if (
    req.method === 'HEAD' ||
    typeof acceptEncoding !== 'string' ||
    !/\bgzip\b/i.test(acceptEncoding) ||
    req.path.endsWith('/stream')
  ) {
    next();
    return;
  }

  const originalWrite = res.write.bind(res) as (chunk?: unknown, encoding?: unknown, callback?: unknown) => boolean;
  const originalEnd = res.end.bind(res) as (chunk?: unknown, encoding?: unknown, callback?: unknown) => Response;
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let passthrough = false;

  const isStreamOrPreEncoded = (): boolean => {
    const contentType = String(res.getHeader('Content-Type') || '');
    return Boolean(res.getHeader('Content-Encoding')) || /text\/event-stream/i.test(contentType) ||
      (contentType.length > 0 && !COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType));
  };

  res.write = ((chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
    if (passthrough || isStreamOrPreEncoded()) {
      passthrough = true;
      for (const buffered of chunks.splice(0)) originalWrite(buffered);
      return originalWrite(chunk, encoding, callback);
    }
    if (chunk !== undefined && chunk !== null) {
      const buffer = toResponseBuffer(chunk, encoding);
      chunks.push(buffer);
      totalBytes += buffer.length;
      if (totalBytes > 8 * 1024 * 1024) {
        passthrough = true;
        for (const buffered of chunks.splice(0)) originalWrite(buffered);
      }
    }
    if (typeof encoding === 'function') (encoding as () => void)();
    else if (typeof callback === 'function') (callback as () => void)();
    return true;
  }) as typeof res.write;

  res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown): Response => {
    const done = typeof chunk === 'function' ? (chunk as () => void)
      : typeof encoding === 'function' ? (encoding as () => void)
      : (callback as (() => void) | undefined);

    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      const buffer = toResponseBuffer(chunk, encoding);
      chunks.push(buffer);
      totalBytes += buffer.length;
    }

    if (passthrough || res.headersSent || isStreamOrPreEncoded() || res.statusCode === 204 || res.statusCode === 304 || totalBytes < 1024) {
      if (!res.headersSent) res.removeHeader('Content-Encoding');
      for (const buffered of chunks.splice(0)) originalWrite(buffered);
      return done ? originalEnd(done) : originalEnd();
    }

    const compressed = zlib.gzipSync(Buffer.concat(chunks, totalBytes), { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(compressed.length));
    originalWrite(compressed);
    return done ? originalEnd(done) : originalEnd();
  }) as typeof res.end;

  next();
}

export function createApp(): Promise<express.Express> {
  const app = express();

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  const supabaseUrl = supabaseProjectUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  // Default 'none' (production). PREVIEW_FRAME_ANCESTORS names exact parent origins that may frame the app.
  const frames = frameAncestorsFromEnv(process.env.PREVIEW_FRAME_ANCESTORS);
  app.use(helmet({
    // X-Frame-Options would still block a framed page in browsers, so it is dropped only when embedding is allowed.
    ...(frames.embeddable ? { frameguard: false } : {}),
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        // React style attributes position chatcn graph nodes; style elements stay 'self'-only.
        'style-src-attr': ["'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        // Supabase Auth calls its project origin directly; Google is reached by
        // top-level OAuth navigation. A custom Supabase domain is allowed explicitly.
        'connect-src': ["'self'", 'https://*.supabase.co', ...(supabaseUrl ? [supabaseUrl] : [])],
        'object-src': ["'none'"],
        'frame-ancestors': frames.sources,
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        'frame-src': ["'self'", 'https://sandpack.codesandbox.io', 'https://codesandbox.io', 'https://*.codesandbox.io', 'https://*.csb.app'],
        'upgrade-insecure-requests': [],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
  }));

  app.use((_req, res, next) => {
    if (process.env.NODE_ENV === 'development') {
      const policy = String(res.getHeader('Content-Security-Policy') ?? '');
      res.setHeader('Content-Security-Policy', policy.replace(/style-src\s+'self'/, "style-src 'self' 'unsafe-inline'"));
    }
    next();
  });
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(requestLoggingMiddleware);
  app.use(gzipCompressionMiddleware);

  // Supabase holds the browser session; project requests send its access token
  // as a Bearer header (see workspaceApi.ts). The retired /api/auth routes stay 404.
  app.use('/api/workspace', createWorkspaceRouter());
  app.use('/api/agents', createAgentRouter());
  app.use(express.json({ limit: '24kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'catalystlab', mode: 'coding-platform', time: new Date().toISOString() });
  });

  // D18: discovery documents for the APIs this deployment operates.
  // No OAuth AS/PRM metadata is published: no authorization server is
  // operated here (bearer JWTs are issued by the identity provider).
  app.get('/api/openapi.json', openApiHandler());
  app.get('/api/docs', discoveryDocsHandler());
  app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: 'Not found.' }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error && typeof error === 'object' && 'type' in error) {
      if (error.type === 'entity.parse.failed') {
        res.status(400).json({ ok: false, error: 'The request body must be valid JSON.' });
        return;
      }
      if (error.type === 'entity.too.large') {
        res.status(413).json({ ok: false, error: 'The request body is too large.' });
        return;
      }
      if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') {
        res.status(415).json({ ok: false, error: 'The request body encoding is not supported.' });
        return;
      }
    }
    logger.error({ error }, '[api] unhandled request error');
    if (!res.headersSent) res.status(500).json({ ok: false, error: 'Request could not be completed.' });
  });

  return Promise.resolve(app);
}
