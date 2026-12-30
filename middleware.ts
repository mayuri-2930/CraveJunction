import { NextRequest, NextResponse } from "next/server";

type Session = { role: "ADMIN" | "STAFF" | "KITCHEN"; exp: number };
const cookieName = "crave_session";
// Keep temporary role selection working even when SESSION_SECRET is not configured.
const TEMP_ROLE_SESSION_SECRET = "crave-junction-temporary-role-access";

async function sessionFromRequest(request: NextRequest): Promise<Session | null> {
  const token = request.cookies.get(cookieName)?.value;
  const secret = process.env.SESSION_SECRET || TEMP_ROLE_SESSION_SECRET;
  if (!token) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) return null;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const bytes = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
    const valid = await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(body));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)))) as Session;
    if (!["ADMIN", "STAFF", "KITCHEN"].includes(payload.role) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const session = await sessionFromRequest(request);
  if (path === "/login") return NextResponse.next();
  if (path === "/") return NextResponse.redirect(new URL(session ? (session.role === "KITCHEN" ? "/kitchen" : "/pos") : "/login", request.url));
  const protectedRoute = ["/pos", "/kitchen", "/admin", "/analysis", "/print"].some((route) => path === route || path.startsWith(`${route}/`));
  if (!protectedRoute) return NextResponse.next();
  if (!session) return NextResponse.redirect(new URL("/login", request.url));
  if (path.startsWith("/pos") && session.role === "KITCHEN") return NextResponse.redirect(new URL("/kitchen", request.url));
  if ((path.startsWith("/admin") || path.startsWith("/analysis")) && session.role !== "ADMIN") return NextResponse.redirect(new URL(session.role === "KITCHEN" ? "/kitchen" : "/pos", request.url));
  return NextResponse.next();
}

export const config = { matcher: ["/", "/login", "/pos/:path*", "/kitchen/:path*", "/admin/:path*", "/analysis/:path*", "/print/:path*"] };
