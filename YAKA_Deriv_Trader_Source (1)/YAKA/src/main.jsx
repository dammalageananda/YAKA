import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const SYMBOLS = [
  { label: "Volatility 10 Index", value: "R_10" },
  { label: "Volatility 75 Index", value: "R_75" },
  { label: "Volatility 100 Index", value: "R_100" }
];
const DURATIONS = [1, 2, 5];

function money(value, currency = "USD") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value));
  } catch {
    return `${Number(value).toFixed(2)} ${currency}`;
  }
}

function App() {
  const wsRef = useRef(null);
  const reqRef = useRef(10);
  const pendingRef = useRef(new Map());
  const contractSubsRef = useRef(new Set());
  const [accounts, setAccounts] = useState([]);
  const [accountType, setAccountType] = useState("demo");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [balance, setBalance] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Connect your Deriv account to begin.");
  const [symbol, setSymbol] = useState("R_10");
  const [duration, setDuration] = useState(1);
  const [autoStake, setAutoStake] = useState(true);
  const [stakePercent, setStakePercent] = useState("2");
  const [maxStake, setMaxStake] = useState("6");
  const [manualStake, setManualStake] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState([]);
  const [activeContract, setActiveContract] = useState(null);
  const [realConfirm, setRealConfirm] = useState(false);

  const selectedAccount = accounts.find((a) => String(a.account_id) === String(accountId));
  const calculatedStake = useMemo(() => {
    if (manualStake.trim() !== "") return Math.max(0, Number(manualStake) || 0);
    if (autoStake && balance !== null) {
      const pct = Math.max(0, Number(stakePercent) || 0);
      const cap = Math.max(0, Number(maxStake) || 0);
      return Math.min(balance * pct / 100, cap);
    }
    return 0;
  }, [manualStake, autoStake, balance, stakePercent, maxStake]);

  useEffect(() => {
    loadAccounts();
    return () => {
      try { wsRef.current?.close(); } catch {}
    };
  }, []);

  async function loadAccounts() {
    setError("");
    try {
      const response = await fetch("/api/accounts", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load accounts");
      setAccounts(data.accounts || []);
      const firstDemo = (data.accounts || []).find((a) => a.account_type === "demo");
      const firstReal = (data.accounts || []).find((a) => a.account_type === "real");
      const preferred = accountType === "demo" ? firstDemo : firstReal;
      if (preferred) {
        setAccountId(String(preferred.account_id));
        setCurrency(preferred.currency || "USD");
      } else if ((data.accounts || []).length) {
        setAccountId(String(data.accounts[0].account_id));
        setAccountType(data.accounts[0].account_type);
        setCurrency(data.accounts[0].currency || "USD");
      }
      if (!(data.accounts || []).length) setNotice("No active Options accounts were returned by Deriv.");
    } catch (e) {
      setError(e.message);
      setNotice("Server connection is not configured yet.");
    }
  }

  function send(payload) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error("Deriv connection is not open.");
    const req_id = ++reqRef.current;
    ws.send(JSON.stringify({ ...payload, req_id }));
    return req_id;
  }

  function request(payload, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
      let req_id;
      try { req_id = send(payload); } catch (e) { reject(e); return; }
      const timer = setTimeout(() => {
        pendingRef.current.delete(req_id);
        reject(new Error("Deriv request timed out. Please reconnect and try again."));
      }, timeoutMs);
      pendingRef.current.set(req_id, { resolve, reject, timer });
    });
  }

  function handleMessage(event) {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (data.error) {
      const message = data.error.message || "Deriv API error";
      if (data.req_id && pendingRef.current.has(data.req_id)) {
        const p = pendingRef.current.get(data.req_id);
        clearTimeout(p.timer); pendingRef.current.delete(data.req_id); p.reject(new Error(message));
      } else setError(message);
      return;
    }
    if (data.req_id && pendingRef.current.has(data.req_id)) {
      const p = pendingRef.current.get(data.req_id);
      clearTimeout(p.timer); pendingRef.current.delete(data.req_id); p.resolve(data);
    }
    if (data.msg_type === "balance" && data.balance) {
      setBalance(Number(data.balance.balance));
      setCurrency(data.balance.currency || currency);
    }
    if (data.msg_type === "proposal_open_contract" && data.proposal_open_contract) {
      const c = data.proposal_open_contract;
      const row = {
        id: c.contract_id,
        status: c.status || (c.is_sold ? "closed" : "open"),
        profit: Number(c.profit || 0),
        buyPrice: Number(c.buy_price || 0),
        payout: Number(c.sell_price || 0),
        symbol: c.underlying || symbol,
        contract: c.contract_type || "",
        date: new Date().toLocaleTimeString()
      };
      setActiveContract(c.is_sold ? null : row);
      if (c.is_sold || c.status === "won" || c.status === "lost" || c.status === "sold") {
        setHistory((old) => {
          if (old.some((x) => String(x.id) === String(row.id))) return old;
          return [row, ...old].slice(0, 30);
        });
      }
    }
  }

  async function connect() {
    if (!accountId) { setError("Select a Deriv account first."); return; }
    setError(""); setConnecting(true); setNotice("Creating a secure Deriv session…");
    try {
      wsRef.current?.close();
      const response = await fetch("/api/otp", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not authenticate with Deriv");
      const ws = new WebSocket(data.url);
      wsRef.current = ws;
      ws.onopen = async () => {
        setConnected(true); setConnecting(false); setNotice("Connected. Loading live balance…");
        try {
          send({ balance: 1, subscribe: 1 });
          send({ portfolio: 1 });
          setNotice(`Connected to ${accountType.toUpperCase()} account.`);
        } catch (e) { setError(e.message); }
      };
      ws.onmessage = handleMessage;
      ws.onerror = () => { setError("WebSocket connection error. Check account access and network."); };
      ws.onclose = () => {
        setConnected(false); setConnecting(false);
        setNotice("Deriv connection closed.");
        pendingRef.current.forEach((p) => { clearTimeout(p.timer); p.reject(new Error("Connection closed")); });
        pendingRef.current.clear();
      };
    } catch (e) {
      setConnecting(false); setConnected(false); setError(e.message); setNotice("Connection failed.");
    }
  }

  function disconnect() {
    try { wsRef.current?.close(); } catch {}
    wsRef.current = null;
    setConnected(false); setBalance(null); setActiveContract(null);
    setNotice("Disconnected from Deriv.");
  }

  async function changeAccountType(type) {
    disconnect();
    setAccountType(type);
    const next = accounts.find((a) => a.account_type === type);
    setAccountId(next ? String(next.account_id) : "");
    setCurrency(next?.currency || "USD");
    setError("");
  }

  async function buy(direction) {
    if (!connected) { setError("Connect to Deriv before placing a trade."); return; }
    if (busy) return;
    if (accountType === "real" && !realConfirm) {
      setError("Enable the REAL ACCOUNT confirmation before trading with real money.");
      return;
    }
    const stake = Number(calculatedStake);
    if (!Number.isFinite(stake) || stake <= 0) { setError("Enter a valid stake greater than zero."); return; }
    if (balance !== null && stake > balance) { setError("Stake cannot be greater than the available balance."); return; }
    setBusy(true); setError(""); setNotice(`Requesting ${direction} price…`);
    try {
      const proposal = await request({
        proposal: 1,
        amount: Number(stake.toFixed(2)),
        basis: "stake",
        contract_type: direction === "RISE" ? "CALL" : "PUT",
        currency,
        duration: Number(duration),
        duration_unit: "m",
        underlying_symbol: symbol
      });
      const p = proposal.proposal;
      if (!p?.id || !Number.isFinite(Number(p.ask_price))) throw new Error("Deriv returned an incomplete price proposal.");
      setNotice(`Buying ${direction} contract…`);
      const bought = await request({ buy: p.id, price: Number(p.ask_price) });
      const contractId = bought.buy?.contract_id;
      if (!contractId) throw new Error("Deriv did not return a contract ID.");
      setActiveContract({
        id: contractId, status: "open", profit: 0,
        buyPrice: Number(bought.buy.buy_price || stake),
        payout: 0, symbol, contract: direction, date: new Date().toLocaleTimeString()
      });
      send({ proposal_open_contract: 1, contract_id: Number(contractId), subscribe: 1 });
      setNotice(`${direction} trade placed. Contract #${contractId}`);
    } catch (e) {
      setError(e.message);
      setNotice("Trade was not confirmed. Check Deriv account and contract availability.");
    } finally { setBusy(false); }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark">Y</div><div><strong>YAKA</strong><span>DERIV TRADER</span></div></div>
        <div className="top-status"><i className={connected ? "dot online" : "dot"} />{connected ? "CONNECTED" : "DISCONNECTED"}</div>
      </header>

      <main className="layout">
        <section className="hero">
          <div><p className="eyebrow">PERSONAL TRADING TERMINAL</p><h1>Trade with <em>control.</em></h1><p className="sub">A focused Deriv dashboard for manual Rise and Fall contracts.</p></div>
          <div className="balance-card"><span>ACCOUNT BALANCE</span><strong>{money(balance, currency)}</strong><small>{accountType.toUpperCase()} ACCOUNT · {currency}</small></div>
        </section>

        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert notice">{notice}</div>}

        <section className="panel connection-panel">
          <div className="panel-heading"><div><span className="eyebrow">01 / ACCOUNT</span><h2>Connection</h2></div><button className="text-button" onClick={loadAccounts}>Refresh accounts</button></div>
          <div className="account-tabs">
            <button className={accountType === "demo" ? "tab active" : "tab"} onClick={() => changeAccountType("demo")}>DEMO ACCOUNT</button>
            <button className={accountType === "real" ? "tab active" : "tab"} onClick={() => changeAccountType("real")}>REAL ACCOUNT</button>
          </div>
          <div className="connect-row">
            <label className="field grow"><span>Deriv account</span><select value={accountId} onChange={(e) => { setAccountId(e.target.value); const a=accounts.find(x=>String(x.account_id)===e.target.value); if(a)setCurrency(a.currency||"USD"); }}><option value="">Select account…</option>{accounts.filter(a=>a.account_type===accountType).map(a=><option key={a.account_id} value={a.account_id}>{a.account_id} · {a.currency}</option>)}</select></label>
            {connected ? <button className="connect-btn secondary" onClick={disconnect}>DISCONNECT</button> : <button className="connect-btn" onClick={connect} disabled={connecting || !accountId}>{connecting ? "CONNECTING…" : "CONNECT DERIV"}</button>}
          </div>
          {accountType === "real" && <label className="confirm"><input type="checkbox" checked={realConfirm} onChange={e=>setRealConfirm(e.target.checked)}/><span>I understand REAL ACCOUNT trades use real money.</span></label>}
        </section>

        <section className="trade-grid">
          <div className="panel settings-panel">
            <div className="panel-heading"><div><span className="eyebrow">02 / CONFIGURATION</span><h2>Trade settings</h2></div></div>
            <label className="field"><span>Market</span><select value={symbol} onChange={e=>setSymbol(e.target.value)}>{SYMBOLS.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
            <div className="field"><span>Duration</span><div className="duration-row">{DURATIONS.map(d=><button key={d} className={duration===d?"duration active":"duration"} onClick={()=>setDuration(d)}>{d} MIN</button>)}</div></div>
            <div className="divider"/>
            <div className="field-row"><label className="field"><span>Auto stake</span><select value={autoStake?"yes":"no"} onChange={e=>{setAutoStake(e.target.value==="yes");setManualStake("");}}><option value="yes">ON</option><option value="no">OFF</option></select></label><label className="field"><span>Balance %</span><input type="number" min="0.1" max="100" step="0.1" value={stakePercent} onChange={e=>setStakePercent(e.target.value)} disabled={!autoStake}/></label></div>
            <div className="field-row"><label className="field"><span>Maximum stake ({currency})</span><input type="number" min="0.35" step="0.01" value={maxStake} onChange={e=>setMaxStake(e.target.value)} disabled={!autoStake}/></label><label className="field"><span>Manual stake ({currency})</span><input type="number" min="0.35" step="0.01" placeholder="Optional override" value={manualStake} onChange={e=>setManualStake(e.target.value)}/></label></div>
            <div className="stake-preview"><span>CALCULATED STAKE</span><strong>{money(calculatedStake, currency)}</strong><small>{manualStake ? "Manual stake override" : autoStake ? `${stakePercent}% of balance, capped at ${money(maxStake,currency)}` : "Auto stake off — enter manual stake"}</small></div>
          </div>

          <div className="panel execution-panel">
            <div className="panel-heading"><div><span className="eyebrow">03 / EXECUTION</span><h2>Place a trade</h2></div><span className="manual-tag">MANUAL</span></div>
            <p className="execution-copy">Choose a direction. The button requests a live price from Deriv and buys only after Deriv confirms the proposal.</p>
            <button className="trade-button rise" disabled={!connected || busy} onClick={()=>buy("RISE")}><span>▲</span><strong>BUY RISE</strong><small>Price goes UP</small></button>
            <button className="trade-button fall" disabled={!connected || busy} onClick={()=>buy("FALL")}><span>▼</span><strong>BUY FALL</strong><small>Price goes DOWN</small></button>
            <p className="execution-foot">{busy ? "Processing Deriv request…" : "No automatic signal or unattended trading."}</p>
          </div>
        </section>

        <section className="panel live-panel">
          <div className="panel-heading"><div><span className="eyebrow">04 / MONITORING</span><h2>Live contract</h2></div></div>
          {activeContract ? <div className="live-contract"><div><span>CONTRACT ID</span><strong>#{activeContract.id}</strong></div><div><span>STATUS</span><strong>{String(activeContract.status).toUpperCase()}</strong></div><div><span>PROFIT / LOSS</span><strong className={activeContract.profit>=0?"positive":"negative"}>{money(activeContract.profit,currency)}</strong></div></div> : <p className="empty">No active contract. Your latest open trade will appear here.</p>}
        </section>

        <section className="panel history-panel">
          <div className="panel-heading"><div><span className="eyebrow">05 / ACTIVITY</span><h2>Trade history</h2></div><span className="history-count">{history.length} RECORDS</span></div>
          {history.length ? <div className="history-table"><div className="history-head"><span>CONTRACT</span><span>MARKET</span><span>RESULT</span><span>P/L</span></div>{history.map((h)=><div className="history-row" key={h.id}><span>#{h.id}</span><span>{h.symbol}</span><span>{String(h.status).toUpperCase()}</span><strong className={h.profit>=0?"positive":"negative"}>{money(h.profit,currency)}</strong></div>)}</div> : <p className="empty">Completed trades will be listed here during this session.</p>}
        </section>
        <footer><span>YAKA TRADER · PERSONAL USE</span><span>Trading involves risk. Verify account mode and stake before every order.</span></footer>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);