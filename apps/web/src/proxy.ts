import { NextResponse, type NextRequest } from "next/server";

// Sends signed-out visitors to /login before the dashboard renders. The API still
// checks the session on every request; this only avoids a flash of empty pages.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("dp_session")) {
    const login = new URL("/login", request.url);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
