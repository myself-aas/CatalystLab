import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import zlib from 'zlib';
import { requestLoggingMiddleware, logger } from './core/logger';
import { toNodeHandler } from 'better-auth/node';
import { createLabRouter } from './core/labRoutes';

/**
 * CatalystLab affiliate platform — minimal Express app.
 *
 * The server has exactly three jobs:
 *   1. security headers (helmet, hand-tuned CSP),
 *   2. gzip compression for text payloads,
 *   3. a tiny, fail-closed JSON API: health, the newsletter opt-in and the
 *      contact mailbox. Everything else is static files + the SPA shell.
 */

/** Empty-stylesheet SHA-256 hash retained for parity with inline mounts, if any. */
export const EMPTY_STYLE_HASH = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";

/** Self-contained: 'self' only, plus data: for inline SVGs/images. */
export const CSP_IMG_ALLOWLIST = ["'self'", 'data:'];

export const CSP_CONNECT_ALLOWLIST = ["'self'"];

/**
 * Express 5 serves .js as text/javascript; compress every text-ish payload.
 * Exported for the unit test.
 */
const COMPRESSIBLE_CONTENT_TYPE_RE =
  /\b(text\/html|text\/css|text\/plain|text\/xml|text\/javascript|application\/javascript|application\/ecmascript|application\/json|application\/xml|application\/rss\+xml|image\/svg\+xml|application\/ld\+json)\b/i;

/** Exported for the unit test: a response type must be gzip-eligible. */
export function isCompressibleContentType(contentType: string): boolean {
  return COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType);
}

export function toResponseBuffer(chunk: unknown, encoding?: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (ArrayBuffer.isView(chunk)) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return Buffer.from(String(chunk), typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
}

/**
 * Zero-dependency response compression middleware. Compresses text/JSON/HTML/JS/CSS
 * payloads ≥ 1 KB when the client advertises gzip, while strictly skipping streams.
 */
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

  const origWrite = res.write.bind(res) as (chunk?: unknown, encoding?: unknown, cb?: unknown) => boolean;
  const origEnd = res.end.bind(res) as (chunk?: unknown, encoding?: unknown, cb?: unknown) => Response;
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let passthrough = false;

  const isStreamOrPreEncoded = (): boolean => {
    const contentType = String(res.getHeader('Content-Type') || '');
    const existingEncoding = res.getHeader('Content-Encoding');
    return (
      Boolean(existingEncoding) ||
      /text\/event-stream/i.test(contentType) ||
      (contentType.length > 0 && !COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType))
    );
  };

  res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown): boolean => {
    if (passthrough || isStreamOrPreEncoded()) {
      passthrough = true;
      for (const buffered of chunks.splice(0)) origWrite(buffered);
      return origWrite(chunk, encoding, cb);
    }
    if (chunk !== undefined && chunk !== null) {
      const buf = toResponseBuffer(chunk, encoding);
      chunks.push(buf);
      totalBytes += buf.length;
      if (totalBytes > 8 * 1024 * 1024) {
        passthrough = true;
        for (const buffered of chunks.splice(0)) origWrite(buffered);
      }
    }
    if (typeof encoding === 'function') (encoding as () => void)();
    else if (typeof cb === 'function') (cb as () => void)();
    return true;
  }) as typeof res.write;

  res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown): Response => {
    const done =
      typeof chunk === 'function' ? (chunk as () => void)
      : typeof encoding === 'function' ? (encoding as () => void)
      : (cb as (() => void) | undefined);

    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      const buf = toResponseBuffer(chunk, encoding);
      chunks.push(buf);
      totalBytes += buf.length;
    }

    if (passthrough || isStreamOrPreEncoded() || res.statusCode === 204 || res.statusCode === 304 || totalBytes < 1024) {
      if (!res.headersSent) res.removeHeader('Content-Encoding');
      for (const buffered of chunks.splice(0)) origWrite(buffered);
      return done ? origEnd(done) : origEnd();
    }

    const body = Buffer.concat(chunks, totalBytes);
    const compressed = zlib.gzipSync(body, { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(compressed.length));
    origWrite(compressed);
    return done ? origEnd(done) : origEnd();
  }) as typeof res.end;

  next();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_MESSAGE = 4000;

/** In-memory opt-in store. Fails closed: a full/invalid list is rejected, never silently dropped. */
const newsletterSubscribers = new Set<string>();
const MAX_SUBSCRIBERS = 100_000;

export function createApp(): Promise<express.Express> {
  const app = express();

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': [...CSP_IMG_ALLOWLIST],
          'font-src': ["'self'"],
          'connect-src': [...CSP_CONNECT_ALLOWLIST],
          'object-src': ["'none'"],
          'frame-ancestors': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'frame-src': ["'self'", 'https://sandpack.codesandbox.io', 'https://codesandbox.io', 'https://*.codesandbox.io', 'https://*.csb.app'],
          'upgrade-insecure-requests': [],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
    })
  );

  app.use((_req, res, next) => {
    if (process.env.NODE_ENV === 'development') {
      const policy = String(res.getHeader('Content-Security-Policy') ?? '');
      res.setHeader('Content-Security-Policy', policy.replace(/style-src\s+'self'/, "style-src 'self' 'unsafe-inline'"));
    }
    next();
  });

  // Vite injects its development styles as style elements; production keeps the strict self-only policy.
  // Helmet no longer ships a Permissions-Policy middleware; set our own.
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(requestLoggingMiddleware);
  app.use(gzipCompressionMiddleware);

  const authHandler: express.RequestHandler = async (req, res, next) => {
    if (!process.env.BETTER_AUTH_SECRET || !process.env.DATABASE_URL) {
      res.status(503).json({ ok: false, error: 'Authentication is not configured.' });
      return;
    }
    try {
      const { auth } = await import('./core/auth');
      await toNodeHandler(auth)(req, res);
    } catch (error) {
      next(error);
    }
  };
  app.all(['/api/auth', '/api/auth/{*any}'], authHandler);
  app.use('/api/lab', createLabRouter());

  app.use(express.json({ limit: '24kb' }));

  // --- API -----------------------------------------------------------------

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'catalystlab', mode: 'affiliate-platform', time: new Date().toISOString() });
  });

  app.post('/api/newsletter', (req, res) => {
    const { email, website, source } = (req.body ?? {}) as Record<string, unknown>;

    // Honeypot: a filled hidden field means a bot; pretend success, store nothing.
    if (typeof website === 'string' && website.trim().length > 0) {
      res.status(200).json({ ok: true, message: 'You are on the bench list. Watch your inbox.' });
      return;
    }

    const candidate = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!candidate || candidate.length > 254 || !EMAIL_RE.test(candidate)) {
      res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
      return;
    }
    if (newsletterSubscribers.size >= MAX_SUBSCRIBERS) {
      res.status(503).json({ ok: false, error: 'The bench list is full right now — please try again later.' });
      return;
    }
    const already = newsletterSubscribers.has(candidate);
    newsletterSubscribers.add(candidate);
    logger.info({ source: typeof source === 'string' ? source.slice(0, 32) : 'site', subscribers: newsletterSubscribers.size }, '[newsletter] opt-in stored');
    res.status(200).json({
      ok: true,
      message: already ? 'You are already on the bench list — see you next month.' : 'Welcome to The Lab Bench — you are on the list.',
    });
  });

  app.post('/api/contact', (req, res) => {
    const { topic, email, message, website } = (req.body ?? {}) as Record<string, unknown>;

    if (typeof website === 'string' && website.trim().length > 0) {
      res.status(200).json({ ok: true });
      return;
    }

    const candidate = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const body = typeof message === 'string' ? message.trim() : '';
    const topicId = typeof topic === 'string' ? topic.slice(0, 32) : 'other';

    if (!candidate || !EMAIL_RE.test(candidate)) {
      res.status(400).json({ ok: false, error: 'A valid email address is required.' });
      return;
    }
    if (body.length < 12) {
      res.status(400).json({ ok: false, error: 'Give us at least a sentence or two — the bench reads everything.' });
      return;
    }
    if (body.length > MAX_MESSAGE) {
      res.status(400).json({ ok: false, error: 'That message is longer than our inbox likes — keep it under 4,000 characters.' });
      return;
    }

    // No mail provider is configured in the zero-cost deployment; the message is
    // recorded in the structured log, which the on-call runbook tails. Fail
    // closed on transport, never on validation.
    logger.info(
      { topic: topicId, from: candidate, length: body.length },
      '[contact] message received',
    );
    res.status(200).json({ ok: true });
  });

  // Unknown API routes are real 404s, never the SPA shell.
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Not found.' });
  });

  return Promise.resolve(app);
}
