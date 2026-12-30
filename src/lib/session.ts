import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Role, SessionUser } from "@/lib/types";

export const SESSION_COOKIE = "crave_session";
const SESSION_AGE_SECONDS = 60 * 60 * 24 * 7;
// Temporary role selection intentionally does not require an environment secret.
const TEMP_ROLE_SESSION_SECRET = "crave-junction-temporary-role-access";
function secret() {
  return process.env.SESSION_SECRET || TEMP_ROLE_SESSION_SECRET;
}
function encode(value: string) { return Buffer.from(value).toString("base64url"); }

export function signSession(payload: Omit<SessionUser, "exp">) {
  const body = encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + SESSION_AGE_SECONDS }));
  const signature = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function verifySession(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) return null;
  try {
    const expected = createHmac("sha256", secret()).update(body).digest();
    const actual = Buffer.from(signature, "base64url");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionUser;
    const roles: Role[] = ["ADMIN", "STAFF", "KITCHEN"];
    return data && roles.includes(data.role) && data.exp > Math.floor(Date.now() / 1000) ? data : null;
  } catch { return null; }
}

export async function getSession() {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}
export async function requireRole(roles: Role[]) {
  const user = await getSession();
  if (!user || !roles.includes(user.role)) throw new Error("Not authorized");
  return user;
}
export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_AGE_SECONDS,
};
