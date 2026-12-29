# Base Copy Trading Bot

Production-oriented copy-trading bot for **Base** (chain id `8453`). It watches configured leader wallets, decodes DEX swaps from transaction receipts, applies risk checks, and mirrors buys/sells from a dedicated hot wallet.

The bot defaults to **dry-run** mode. Live trading stays off until you set `DRY_RUN=false` and provide a funded `PRIVATE_KEY`.

For technical support, questions, or collaboration opportunities, feel free to contact me at [gmail: summertime6791@gmail.com, telegram: https://t.me/trade_SEB].

## What it does

- Polls Base blocks and detects transactions sent by enabled leader wallets
- Reconstructs swaps from ERC-20 / WETH balance changes (Uniswap, Aerodrome-style routers, aggregators)
- Copies **buys** of non-quote tokens paid with WETH/ETH
- Copies **sells** back to WETH/ETH, optionally matching the leader’s exit percentage
- Sizes orders by fixed ETH, percent of leader notional, or percent of portfolio
- Quotes Uniswap V3 first, then Uniswap V2, and enforces slippage
- Screens tokens for bytecode, ERC-20 metadata, and round-trip liquidity
- Enforces max positions, daily loss, gas ceiling, stale-tx cutoff, and a failure circuit breaker
- Persists processed txs, trades, and positions in SQLite
- Exposes `/health` and optional Telegram alerts

## Architecture

```
leaders.json ──► LeaderWatcher ──► SwapDecoder ──► RiskManager
                                                      │
                                                      ▼
wallet / RPC  ◄── CopyExecutor ◄── Sizer ◄── TokenSafety
                      │
                      ▼
                 SQLite + Telegram + /health
```

## Requirements

- Node.js 20.11+
- A Base RPC URL (websocket optional)
- A dedicated bot wallet if you later disable dry-run

## Setup

```bash
cp .env.example .env
cp config/leaders.example.json config/leaders.json
```

Edit `.env` and `config/leaders.json`:

1. Set `BASE_RPC_URL` (and `BASE_WS_URL` if you have one).
2. Add real leader addresses and set `"enabled": true`.
3. Leave `DRY_RUN=true` until decoded trades and sizing look correct.
4. For live mode, set a `PRIVATE_KEY` for a wallet that holds only the ETH you are willing to trade.

Install and run (after you choose to install dependencies):

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Useful commands:

```bash
npm run status
npm run leaders
npm run positions
npm run build
npm start
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `DRY_RUN` | Simulate copies without broadcasting transactions |
| `COPY_MODE` | `fixed`, `percent_leader`, or `percent_portfolio` |
| `COPY_PERCENT` / `COPY_FIXED_ETH` | Sizing inputs |
| `MIN_COPY_ETH` / `MAX_COPY_ETH` | Per-trade bounds |
| `MAX_SLIPPAGE_BPS` | Slippage tolerance, default 150 = 1.5% |
| `CONFIRMATIONS` | Blocks to wait before acting on a leader tx |
| `MAX_TX_AGE_SECONDS` | Skip stale leader trades |
| `MAX_OPEN_POSITIONS` | Cap concurrent copied bags |
| `MAX_DAILY_LOSS_ETH` | Halt new risk after realized daily loss |
| `TOKEN_WHITELIST` / `TOKEN_BLACKLIST` | Comma-separated token addresses |
| `HEALTH_PORT` | HTTP health server, `0` disables |

Leader entries support per-wallet `copyBuys`, `copySells`, and `maxCopyEth`.

## Runtime modes

**Dry-run (default).** The bot decodes leader swaps, runs risk checks, quotes a route, and records simulated fills. No private key is required.

**Live.** Set `DRY_RUN=false` and `PRIVATE_KEY`. Buys spend native ETH through Uniswap V3 SwapRouter02 or Uniswap V2. Sells approve the router if needed and swap back to ETH.

## Safety notes

- Use a hot wallet with limited funds. Never reuse a treasury or cold wallet key.
- Keep `DRY_RUN=true` until you have inspected `npm run status` output.
- Leader wallets can trade illiquid or malicious tokens. Liquidity screening reduces risk; it does not eliminate it.
- Base reorgs are uncommon but possible. Increase `CONFIRMATIONS` if you prefer slower, safer copies.
- The public `https://mainnet.base.org` endpoint is rate-limited. Use a dedicated RPC in production.

## Docker

```bash
docker compose up --build
```

The container reads `.env`, mounts `./data` and `./config`, and serves health on port `8787`.

## Project layout

```
config/                 Leader list and Base token/router addresses
src/chain/              RPC clients, ABIs, token metadata
src/watcher/            Block polling and leader tx detection
src/decoder/            Receipt-based swap reconstruction
src/copy/               Sizing, quoting, execution
src/risk/               Trade filters, circuit breaker, token screens
src/db/                 SQLite persistence
src/notify/             Telegram alerts
tests/                  Unit tests for sizing, risk, and amounts
```

## Contact Information

- Gmail: summertime6791@gmail.com
- Telegram: https://t.me/trade_SEB
