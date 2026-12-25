import { buildAuditPdf, type AuditPdfItem } from '../audit-pdf';
import { apiRequest, readPage, sessionToken } from '../session';

export async function GET(request: Request) {
  const token = await sessionToken();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!token) return new Response('Sign in to export audit history.', { status: 401, headers });
  const incoming = new URL(request.url).searchParams;
  const format = incoming.get('format') === 'json' ? 'json' : 'pdf';
  const upstream = new URLSearchParams();
  for (const key of ['scope', 'before', 'ids']) {
    const value = incoming.get(key);
    if (value) upstream.set(key, value);
  }
  const response = await apiRequest(token, '/operations/audit?' + upstream).catch(() => null);
  if (!response?.ok)
    return new Response('Audit export unavailable.', { status: response?.status ?? 503, headers });
  if (format === 'json') {
    return new Response(response.body, {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="mistri-audit.json"',
      },
    });
  }
  const payload = readPage<AuditPdfItem>(await response.json().catch(() => null));
  if (!payload) return new Response('Audit export unavailable.', { status: 502, headers });
  const scope = upstream.get('scope') ?? 'operations';
  const safeScope = /^[a-z]+$/.test(scope) ? scope : 'operations';
  const pdf = buildAuditPdf({ scope: safeScope, items: payload.items });
  return new Response(new Uint8Array(pdf), {
    headers: {
      ...headers,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="mistri-audit-${safeScope}.pdf"`,
    },
  });
}
