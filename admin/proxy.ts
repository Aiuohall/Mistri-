import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '')
    .split(':')[0]
    .toLowerCase();

  if (host.startsWith('admin.') && request.nextUrl.pathname === '/') {
    const target = request.nextUrl.clone();
    target.pathname = '/ops';
    return NextResponse.rewrite(target);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/'],
};
