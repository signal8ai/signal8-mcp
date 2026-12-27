/**
 * One stderr line per failed `/mcp` request, with the reason the client was refused.
 *
 * Why: Cloudflare showed ~12% of Claude's MCP calls getting a 400 (2026-12-27), and nothing on the box
 * recorded why. The SDK transport writes its 4xx answers (unsupported MCP-Protocol-Version, invalid
 * JSON-RPC, batched initialize...) straight to the response, Caddy keeps no access log for this vhost,
 * and the PM2 log only had startup lines.
 *
 * Logged: status, JSON-RPC method names, the MCP-Protocol-Version / Accept / Content-Type headers, a
 * trimmed User-Agent, whether an Authorization header was sent (never its value) and the error message
 * from OUR response body. Never logged: the request body, tool arguments, tokens.
 *
 * 401 is skipped: it is the normal OAuth sign-in challenge, one per connector sign-in.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';

const BODY_CAP = 600;
const SKIP_STATUSES = new Set([401]);

const clip = (v: unknown, n: number): string | null =>
  typeof v === 'string' && v.length > 0 ? v.replace(/[\r\n]+/g, ' ').slice(0, n) : null;

/** JSON-RPC method names of a parsed body (a response message from the client has none: shown as "(response)"). */
export function rpcMethodsOf(body: unknown): string[] {
  if (body === undefined || body === null) return [];
  const msgs = Array.isArray(body) ? body : [body];
  return msgs.slice(0, 5).map((m) => {
    const method = (m as { method?: unknown } | null)?.method;
    if (typeof method === 'string') return method.replace(/[^\w/.$-]/g, '?').slice(0, 64);
    return m && typeof m === 'object' && 'id' in m ? '(response)' : '(invalid)';
  });
}

/** The error message in a JSON-RPC error body, else the start of the text with tags stripped. */
export function reasonOf(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } };
    const msg = clip(parsed?.error?.message, 300);
    if (msg) return msg;
  } catch {
    // Not JSON (an HTML error page, or a stream cut at BODY_CAP): fall through.
  }
  return clip(body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), 200);
}

type Write = (line: string) => void;

export function mcpErrorLogger(write: Write = (l) => process.stderr.write(l)): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const keep = (chunk: unknown, encoding?: unknown): void => {
      if (size >= BODY_CAP || chunk === undefined || chunk === null || typeof chunk === 'function') return;
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : chunk instanceof Uint8Array
          ? Buffer.from(chunk)
          : Buffer.from(String(chunk), typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
      chunks.push(buf.subarray(0, BODY_CAP - size));
      size += Math.min(buf.length, BODY_CAP - size);
    };

    const origWrite = res.write.bind(res) as (...a: unknown[]) => boolean;
    const origEnd = res.end.bind(res) as (...a: unknown[]) => Response;
    (res as unknown as { write: (...a: unknown[]) => boolean }).write = (...a: unknown[]) => {
      if (res.statusCode >= 400) keep(a[0], a[1]);
      return origWrite(...a);
    };
    (res as unknown as { end: (...a: unknown[]) => Response }).end = (...a: unknown[]) => {
      if (res.statusCode >= 400) keep(a[0], a[1]);
      return origEnd(...a);
    };

    res.on('finish', () => {
      const status = res.statusCode;
      if (status < 400 || SKIP_STATUSES.has(status)) return;
      const line = {
        evt: 'mcp_http_error',
        ts: new Date().toISOString(),
        status,
        http: req.method,
        host: clip(req.hostname, 64),
        rpc: rpcMethodsOf(req.body),
        protocolVersion: clip(req.headers['mcp-protocol-version'], 40),
        accept: clip(req.headers.accept, 80),
        contentType: clip(req.headers['content-type'], 60),
        ua: clip(req.headers['user-agent'], 120),
        auth: Boolean(req.headers.authorization),
        reason: reasonOf(Buffer.concat(chunks).toString('utf8')),
      };
      write(`${JSON.stringify(line)}\n`);
    });
    next();
  };
}

/**
 * express.json() rejects a body that is not JSON before the route runs, and Express's default handler
 * answers with an HTML page. An MCP client expects JSON-RPC, so answer -32700 like the SDK does.
 */
export function mcpBodyParseErrorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  const e = err as { type?: unknown; status?: unknown } | null;
  if (res.headersSent || e?.type !== 'entity.parse.failed') {
    next(err);
    return;
  }
  res.status(400).json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error: Invalid JSON' }, id: null });
}
