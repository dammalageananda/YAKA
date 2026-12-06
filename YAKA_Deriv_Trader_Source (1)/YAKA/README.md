# YAKA Deriv Trader

A Vite + React personal dashboard for manual Deriv Rise/Fall options trading.

## Features
- Demo and Real account selection (loads accounts from Deriv)
- Live balance subscription
- Volatility 10 / 75 / 100 market selection
- 1, 2, and 5 minute duration
- Auto stake percentage with maximum stake cap
- Optional manual stake override
- Separate BUY RISE and BUY FALL execution buttons
- Live open-contract updates and session trade history
- Server-side PAT handling through Vercel Functions

## Security
The Deriv PAT is read only by the Vercel server functions. Do not put it in `src/`, `VITE_*` variables, GitHub, or browser storage. Never send the PAT in chat. If a PAT has been exposed publicly, revoke it and create a new one.

## Required Vercel environment variables
Set these in Vercel Project Settings → Environment Variables for Production and Preview:
- `DERIV_PAT`: your Deriv Personal Access Token with the required trading/account permissions
- `DERIV_APP_ID`: the App ID for the same Deriv application

Redeploy after setting environment variables.

## Run locally
1. Install Node.js 20 or newer.
2. `npm install`
3. For local API functions, use Vercel CLI (`npx vercel dev`) after creating `.env.local` with `DERIV_PAT` and `DERIV_APP_ID`.
4. Open the local URL printed by Vercel CLI.

## Deploy to Vercel
1. Push this folder to the GitHub repository.
2. Import the repository into Vercel.
3. Framework Preset: **Vite**.
4. Build Command: `npm run build`.
5. Output Directory: `dist`.
6. Add the two environment variables above.
7. Deploy.

## Important limitations
- Trading is manual: buttons place one contract only after a live proposal is received. There is no signal generator or unattended auto-trading.
- Auto Stake calculates the stake amount; it does not automatically place trades.
- The trade history is session-only and clears when the page is refreshed.
- Verify the selected account, market, duration, and stake before each order. Real-money trading can result in loss.
- Deriv may change available symbols, contract availability, account API schemas, or minimum stake requirements. Test in Demo first and verify all behavior before enabling Real trading.