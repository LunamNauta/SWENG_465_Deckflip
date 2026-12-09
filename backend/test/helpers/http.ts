// A stand-in for Express's request and response, so a controller can be called directly and what it answered inspected.
// Pass them to a controller as `req as never, res as never`.

export interface FakeRes {
  statusCode: number;
  body: unknown;
  headers: Record<string, unknown>;
  headersSent: boolean;
  locals: Record<string, unknown>;
  status(code: number): FakeRes;
  json(body: unknown): FakeRes;
  send(body?: unknown): FakeRes;
  set(name: string, value: unknown): FakeRes;
  setHeader(name: string, value: unknown): FakeRes;
  redirect(url: string): FakeRes;
}

// locals is res.locals: requireAuth puts the signed-in user's id there, e.g. fake_res({ userId: 7 })
export function fake_res(locals: Record<string, unknown> = {}): FakeRes {
  const res: FakeRes = {
    statusCode: 200,
    body: undefined,
    headers: {},
    headersSent: false,
    locals,
    status(code) { res.statusCode = code; return res; },
    json(body) { res.body = body; res.headersSent = true; return res; },
    send(body) { res.body = body; res.headersSent = true; return res; },
    set(name, value) { res.headers[name.toLowerCase()] = value; return res; },
    setHeader(name, value) { res.headers[name.toLowerCase()] = value; return res; },
    redirect(url) { res.statusCode = 302; res.headers.location = url; res.headersSent = true; return res; },
  };
  return res;
}

export interface FakeReqInit {
  body?: unknown;
  query?: Record<string, unknown>;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

export function fake_req(init: FakeReqInit = {}) {
  const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]));
  return { body: init.body ?? {}, query: init.query ?? {}, params: init.params ?? {}, headers };
}

// What a controller sent back, for assertions: { status: 400, body: { error: '...' } }
export function answered(res: FakeRes): { status: number; body: unknown } {
  return { status: res.statusCode, body: res.body };
}
