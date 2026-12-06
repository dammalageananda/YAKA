import { derivFetch, sendJson } from "./_deriv.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed" });
  try {
    const result = await derivFetch("/trading/v1/options/accounts");
    const accounts = result?.data?.accounts || result?.accounts || [];
    // Only return the account identifiers and display-safe fields needed by the UI.
    const safe = accounts.map((a) => ({
      account_id: a.account_id || a.id,
      account_type: String(a.account_type || a.type || "").toLowerCase(),
      currency: a.currency || "USD",
      balance: a.balance ?? null,
      status: a.status || "active"
    })).filter((a) => a.account_id && ["demo", "real"].includes(a.account_type));
    return sendJson(res, 200, { accounts: safe });
  } catch (error) {
    return sendJson(res, 502, { error: error.message || "Could not load Deriv accounts" });
  }
}