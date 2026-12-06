import { derivFetch, sendJson } from "./_deriv.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });
  try {
    const accountId = String(req.body?.account_id || "");
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(accountId)) {
      return sendJson(res, 400, { error: "Invalid account ID" });
    }
    const result = await derivFetch(
      `/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,
      { method: "POST" }
    );
    const url = result?.data?.url;
    if (!url || !url.startsWith("wss://api.derivws.com/")) {
      return sendJson(res, 502, { error: "Deriv did not return a valid secure WebSocket URL" });
    }
    return sendJson(res, 200, { url });
  } catch (error) {
    return sendJson(res, 502, { error: error.message || "Could not create Deriv session" });
  }
}