const BASE = process.env.TMDB_BASE || "https://api.themoviedb.org/3";

// The site key. It is used when TMDB_API_KEY is not set, so every visitor gets
// titles. This repo is public, so the key is public too.
export const TMDB_KEY =
  process.env.TMDB_API_KEY || "f8efbe8d6d2264c20330ff5d69e3bc48";

export async function tmdb(path, params = {}) {
  const key = TMDB_KEY;

  const url = new URL(BASE + path);
  url.searchParams.set("api_key", key);
  for (const [k, v] of Object.entries(params)) {
    if (v != null) url.searchParams.set(k, v);
  }

  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`TMDB ${res.status}: ${body}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}
