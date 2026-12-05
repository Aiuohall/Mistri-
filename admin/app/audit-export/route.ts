import { apiRequest, sessionToken } from '../session';
export async function GET(request: Request) {
  const token = await sessionToken();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!token) return new Response('Sign in to export audit history.', { status: 401, headers });
  const query = new URL(request.url).searchParams;
  const response = await apiRequest(token, '/operations/audit?' + query).catch(() => null);
  if (!response?.ok)
    return new Response('Audit export unavailable.', { status: response?.status ?? 503, headers });
  return new Response(response.body, {
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="mistri-audit.json"',
    },
  });
}
