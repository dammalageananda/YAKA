const API = "https://api.derivws.com";

export function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

export async function derivFetch(path, options = {}) {
  const pat = requiredEnv("DERIV_PAT");
  const appId = requiredEnv("DERIV_APP_ID");
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${pat}`,
      "Deriv-App-ID": appId,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.message || body?.error?.message || `Deriv API returned HTTP ${response.status}`;
    throw new Error(message);
  }
  return body;
}

export function sendJson(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store").json(body);
}