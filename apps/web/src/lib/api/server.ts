import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const API_URL = process.env.API_URL ?? "http://localhost:8080";

export class NotFoundError extends Error {}

// apiGet calls the Go API from a Server Component, forwarding the user's session cookie.
// A missing or expired session sends the user to /login.
export async function apiGet<T>(
  path: string,
  query?: Record<string, string | undefined>,
): Promise<T> {
  const url = new URL(`/api/v1${path}`, API_URL);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v && v !== "all") url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: { cookie: (await cookies()).toString(), accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 401) redirect("/login");
  if (res.status === 404) throw new NotFoundError(path);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `GET ${path} failed with ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// orNull turns a 404 into null so pages can call notFound().
export async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}
