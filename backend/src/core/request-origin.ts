// The address a request came to, e.g. https://deckflip.shop, so the API docs can point at the server that is actually serving them
// (and not at localhost). Behind a reverse proxy the proxy's X-Forwarded-* headers say what the browser typed.
// Only used to fill in a link, never to decide anything about who is allowed to do what

export interface OriginSource {
  protocol: string;
  get(name: string): string | undefined;
}

// The first value of a header that a chain of proxies may have added to ("a, b" -> "a")
function first(value: string | undefined): string {
  return (value ?? '').split(',')[0]?.trim() ?? '';
}

// Hostname (or IPv4 / [IPv6]) with an optional port. Anything else in a Host header is not trusted to be put in a URL
const HOST = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

// null when the request has no usable Host header, so the caller falls back to a relative address
export function request_origin(req: OriginSource): string | null {
  const proto = first(req.get('x-forwarded-proto')) || req.protocol;
  const host = first(req.get('x-forwarded-host')) || first(req.get('host'));
  if (!/^https?$/.test(proto) || !HOST.test(host)) return null;
  return `${proto}://${host}`;
}
