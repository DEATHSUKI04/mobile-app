# FABLE 1.0.0 — Phase 1 Technical Design

> Status: **PROPOSED — awaiting approval.** No implementation code has been written.
> Scope: Ethereum Mainnet, read-only. Paper trading only. No keys, no signing, no broadcasting.

Contents

1. Technical architecture
2. Component dependency diagram
3. Database schema
4. API specification
5. Project folder structure
6. Data flow
7. Development roadmap
8. Risk and security assessment
9. Testing strategy
10. Initial implementation plan (Phase 2)
11. Decisions requiring your input

---

## 1. Technical architecture

### 1.1 Guiding principles

| Principle | How it is enforced |
|---|---|
| Read-only chain access | A single `RpcClient` gate exposes an **allowlist** of JSON-RPC methods. `eth_sendRawTransaction`, `eth_sendTransaction`, `eth_sign*`, `personal_*` and `wallet_*` are rejected before any network I/O. A test asserts this, and an import-lint test forbids `eth_account` signing APIs anywhere in `src/`. |
| Engines are independent | Each engine is a pure-ish class whose inputs are typed snapshots and whose output is a typed object. Engines never import each other, the DB, or FastAPI. |
| No silent fallbacks | Missing data is represented explicitly (`DataStatus.UNKNOWN`, `missing: list[str]`). Nothing defaults to "safe" or to zero. |
| Money is `Decimal` | All prices, amounts, fees, P&L: `decimal.Decimal` with a project-wide context (precision 50). Raw token amounts are Python `int` (uint256). Stored as TEXT in SQLite (see 3.1). |
| Explainability | Every score is a list of `(component, value, weight, contribution, reason)` rows, persisted with the signal. |
| Honest labelling | Scores are "strategy score (heuristic, 0–100)", never "probability". Security results never say "safe". |

### 1.2 Process model

FABLE v1 runs as **one Python process** (FastAPI + background workers started in the app lifespan) plus the static frontend. This is the simplest thing that works with SQLite (one writer, WAL mode for concurrent readers).

The workers are written against interfaces, not against FastAPI, and can be split into a separate `fable-worker` process later (setting `FABLE_RUN_WORKERS=false` on the API process) without code changes, once the DB moves to PostgreSQL.

```
┌──────────────────────────── fable process ─────────────────────────────┐
│  FastAPI (REST + WebSocket)          Worker supervisor (asyncio tasks) │
│        │                                  │                            │
│        │                   ┌──────────────┼──────────────┐             │
│        │             BlockWatcher   LogIngestor   PriceUpdater          │
│        │                   └──────► EventBus ◄────────┘                │
│        │                              │                                │
│        │    Discovery → Engines (Sniper, Trend, Security) → Decision    │
│        │                              │                                │
│        └──────── Services ◄── Approval / Paper / Portfolio / Risk       │
│                         │                                              │
│                  Repositories (SQLAlchemy) → SQLite (WAL)              │
└────────────────────────────────────────────────────────────────────────┘
```

### 1.3 Layers

1. **Domain** (`fable.domain`): Pydantic/dataclass value objects and enums (`Signal`, `SecurityFinding`, `Proposal`, `Fill`, `Money`…). No I/O. Every other layer depends on this; it depends on nothing.
2. **Infrastructure** (`fable.chain`, `fable.db`): RPC client, DEX adapters, ABI decoding, SQLAlchemy models, repositories.
3. **Engines** (`fable.engines.*`): Sniper, Trend, Security, Risk, Decision. Input: domain snapshots. Output: domain objects. No DB, no RPC — data is fetched by services and passed in. (Exception: Security needs live `eth_call`s, so it receives a narrow `ContractInspector` protocol, never the raw RPC client.)
4. **Services** (`fable.services`): orchestrate engines + repositories + event bus: `DiscoveryService`, `SignalService`, `ApprovalService`, `PaperTradingService`, `PortfolioService`, `AnalyticsService`, `BacktestService`.
5. **API** (`fable.api`): FastAPI routers, request/response schemas, WebSocket hub. Calls services only.
6. **Composition root** (`fable.app`): builds the object graph from `Settings` (manual dependency injection via a `Container` dataclass; FastAPI `Depends` resolves from the container). No global singletons other than the container.

### 1.4 Key technology decisions

| Area | Decision | Rationale |
|---|---|---|
| Runtime | Python 3.13, `asyncio` | Required; web3.py v7 and SQLAlchemy 2 support it. |
| Chain | **web3.py v7** `AsyncWeb3`, `AsyncHTTPProvider`, `WebSocketProvider` (persistent connection) | Native async, `eth_subscribe` support. |
| Web | FastAPI + Pydantic v2 + Uvicorn | Required. |
| DB | SQLAlchemy 2.0 (async, `aiosqlite`), **Alembic** migrations, SQLite WAL mode | Required; Alembic gives versioned migrations; models portable to PostgreSQL. |
| Config | `pydantic-settings`, `.env` file, `FABLE_` prefix; secrets typed as `SecretStr` | Credentials never printed or serialised. |
| Logging | `structlog` → JSON lines; redaction processor for URLs/keys | Structured, greppable, safe. |
| Indicators | Own pure-Python implementations (float64), no TA-Lib | Fully tested, no native dependency, no hidden defaults. Indicators are analytical, not accounting, so float is acceptable; every value that becomes money is converted to `Decimal`. |
| Frontend | Vite + React 18 + TypeScript (strict) + Tailwind CSS + TradingView **lightweight-charts** + TanStack Query + React Router | Required stack + standard data-fetching/caching. |
| Tests | pytest, pytest-asyncio, hypothesis (property tests for accounting), respx (HTTP mocking); Vitest + Testing Library on the frontend | |
| Quality | ruff (lint+format), mypy `--strict`, `tsc --noEmit`, ESLint | |
| Packaging | `uv` for Python deps (lockfile), `npm` for frontend; Docker Compose for deployment | Reproducible builds. |

### 1.5 Accounting currency

All pairs considered in v1 are quoted against **WETH** (and optionally USDC/USDT, Phase 3 stretch). FABLE therefore keeps the paper portfolio's books **in ETH**, and shows USD equivalents using the on-chain **Chainlink ETH/USD** feed. This keeps strategy P&L separate from ETH/USD movement and makes gas costs (paid in ETH) native. *(Open question 11.1 — USD books are possible but mix FX exposure into strategy results.)*

### 1.6 Ethereum data layer

**Providers.** `FABLE_RPC_HTTP_URLS` (comma-separated, priority order) and optional `FABLE_RPC_WS_URL`. Each provider is wrapped in:

- token-bucket rate limiter (configurable req/s and burst),
- retry with exponential backoff + jitter on transport errors, HTTP 429 and JSON-RPC `-32005`/"limit exceeded" errors,
- circuit breaker (open after N consecutive failures, half-open probe after cooldown),
- failover to the next healthy provider,
- health metrics (latency p50/p95, error rate, last block seen) exposed on `/api/v1/system/status`.

If **no** provider is healthy, workers pause, the system status becomes `DEGRADED`/`OFFLINE`, signal generation stops, open-position monitoring marks prices `STALE`, and **no new proposals can be approved** (approval needs a fresh quote).

**Block monitoring.** `newHeads` subscription when WS is available, otherwise `eth_blockNumber` polling (default every 4 s). A missed range is back-filled.

**Reorg handling.**
- `BlockCursor` stores, for the last `REORG_WINDOW` (default 64) blocks, `(number, hash, parent_hash)`.
- Each new head's `parent_hash` is checked against the stored hash of `number-1`. On mismatch, walk back until hashes agree (the fork point), then emit `ChainReorged(fork_block)`.
- All chain-derived rows (`chain_event`, `swap`, `liquidity_event`, `trading_pair` discovery) carry `block_number` and `block_hash`. On reorg, rows above the fork point are marked `removed=true` (not deleted, for auditability), and dependent aggregates (candles touching those blocks, market snapshots) are recomputed.
- Logs delivered by subscription with `removed: true` are applied the same way.
- **Confirmation depth**: events are processed immediately as `TENTATIVE` and become `CONFIRMED` after `CONFIRMATIONS` (default 3) blocks. Signals may be generated from tentative data but carry a `data_quality` warning; proposals require confirmed pair creation.

**Duplicate prevention.** Unique constraint on `chain_event(chain_id, tx_hash, log_index, block_hash)`; inserts use `INSERT … ON CONFLICT DO NOTHING`. Combined with a persistent ingestion checkpoint, restarts and overlapping back-fills are idempotent.

**Log back-fill.** `eth_getLogs` in adaptive block ranges (start 2,000 blocks; halve on "range too large"/result-size errors; grow slowly on success).

**DEX adapters** behind a `DexAdapter` protocol:

```python
class DexAdapter(Protocol):
    name: str                                   # "uniswap_v2"
    def factory_event_filters(self) -> list[LogFilter]: ...
    def decode_pair_created(self, log: RawLog) -> PairCreated: ...
    def pool_event_topics(self) -> list[HexStr]: ...   # Swap, Sync/Mint/Burn
    def decode_pool_event(self, log: RawLog, pair: PairRef) -> PoolEvent: ...
    async def reserves(self, pair: PairRef, block: BlockId) -> PoolState: ...
    async def quote_exact_in(self, pair: PairRef, token_in: Address, amount_in: int, block: BlockId) -> Quote: ...
```

| Adapter | Discovery event | Pool events | Price | Quote (for fills) |
|---|---|---|---|---|
| Uniswap V2 | `PairCreated(token0, token1, pair, n)` on factory `0x5C69…aA6f` | `Swap`, `Sync`, `Mint`, `Burn` | reserves ratio (decimal-adjusted) | exact constant-product `getAmountOut` math (0.3% fee) on reserves at block |
| Uniswap V3 | `PoolCreated(token0, token1, fee, tickSpacing, pool)` on factory `0x1F98…F984` | `Swap`, `Mint`, `Burn` | `sqrtPriceX96` from `slot0` | `eth_call` to **QuoterV2** `quoteExactInputSingle` (handles tick crossing exactly) |

Contract addresses are configuration defaults and are sanity-checked at startup (`eth_getCode` non-empty, `eth_chainId == 1`).

**Token metadata.** `name()`, `symbol()`, `decimals()`, `totalSupply()` via `eth_call`, batched with Multicall3 (`0xcA11…CA11`) when available. Handles: missing functions, `bytes32` names (old tokens), reverts, non-UTF8, absurd decimals (>36). Each field has its own `DataStatus`; a token with unreadable `decimals` cannot be priced → `UNKNOWN`, never assumed 18.

**USD reference.** Chainlink ETH/USD aggregator `latestRoundData()`; marked `STALE` if `updatedAt` is older than the configured heartbeat tolerance.

### 1.7 Token discovery engine

Consumes `PairCreated`/`PoolCreated`, filters to pairs with a supported quote asset (WETH in v1), registers `Token` + `TradingPair`, then tracks the pair:

| Metric | Source | Notes |
|---|---|---|
| creation block/time | factory event + block header | |
| initial liquidity | first `Mint` (V2) / first `Mint` + balances (V3) | in ETH |
| current liquidity | V2 reserves; V3 pool token balances **and** "depth": ETH required to move price ±2% via quote | V3 in-range liquidity ≠ TVL; both reported |
| volume, buys, sells, tx count | decoded `Swap` events, classified by direction relative to WETH | rolling 5m/1h/24h windows |
| price history | per-swap execution price → OHLCV candles (1m, 5m, 15m, 1h) | candles built from swaps, see 1.9 |
| FDV (estimated) | `totalSupply × price` | **Market cap is reported as UNKNOWN** unless a circulating-supply source is configured; rebasing/mintable supply flagged |

Tracking policy (to stay inside RPC budgets): newly discovered pairs are tracked at full resolution for `SNIPER_TRACK_WINDOW` (default 24 h); pairs that keep liquidity ≥ threshold and volume are promoted to the **trend universe**; the rest are archived (data kept, polling stopped). A configurable **watchlist** of established tokens is always tracked for the Trend engine.

### 1.8 Strategy engines

Both engines emit the same normalized type:

```python
class EngineSignal(BaseModel):
    engine: Literal["SNIPER", "TREND"]
    strategy_version: str                 # e.g. "sniper-1.0.0+cfg:3f9a"
    pair_id: int
    direction: Literal["LONG", "EXIT", "NONE"]   # v1 is long-only (spot)
    qualified: bool
    components: list[ScoreComponent]      # name, raw value, normalized 0..1, weight, reason
    score: Decimal                        # 0..100 heuristic, NOT a probability
    entry_rationale: list[str]
    supporting_metrics: dict[str, MetricValue]
    missing: list[str]                    # data that could not be obtained
    warnings: list[str]
    data_quality: Literal["GOOD", "DEGRADED", "INSUFFICIENT"]
    observed_at_block: int
    created_at: datetime
    expires_at: datetime
```

**Sniper engine** (pairs younger than `SNIPER_MAX_AGE`). Gates (all must pass) then weighted components:

- Gates: confirmed pair; min liquidity; security engine has **no VERIFIED RISK**; sell simulation not failing; data quality not INSUFFICIENT.
- Components: liquidity depth; liquidity stability (no removals > x%); buy/sell ratio (unique buyers, not just tx count — wash-trading guard); volume acceleration (5m vs 30m rate); holder concentration (top-10 share, excluding pair/burn); deployer activity (deployer selling, transferring large supply); contract permissions and trading restrictions (from security engine); simulated buy/sell tax.
- Explicit rule: **age and price increase alone never qualify a signal** — a minimum number of independent components must exceed thresholds (configurable, default 4).

**Trend engine** (pairs with ≥ `TREND_MIN_CANDLES`, default 200 completed candles of the configured timeframe).

- Indicators: RSI (Wilder, 14), MACD (12/26/9, EMA seeded by SMA), EMA 9/21/50, volume SMA (20), relative volume, momentum (ROC n), volatility (stdev of log returns, annualisation explicit), ATR (Wilder, 14), support/resistance (swing pivots clustered within ATR × k; labelled "estimated").
- Only **completed candles** are used. The candle in progress is excluded by construction (`CandleSeries.closed()` API), and a test fails if any signal reads index `t+1`.
- Entry/exit rules are **declarative config** (stored in `strategy_configuration`), e.g. `ema9 > ema21 AND close > ema50 AND macd_hist crosses_above 0 AND rel_volume >= 1.5`, evaluated by a small safe rule evaluator (no `eval`). The default rule set is trend-following; an "oversold → buy" rule is not shipped as a default.
- Exits: ATR-based stop, trailing stop, take-profit at R-multiple, opposite crossover, max holding time.

**Security engine.** Each check returns `SecurityFinding(check, status, evidence, explanation)` with `status ∈ {VERIFIED_RISK, WARNING, UNKNOWN, NOT_DETECTED}`.

| Check | Method |
|---|---|
| ownership | `owner()`/`getOwner()` call; renounced if zero/dead address; else WARNING |
| privileged functions (mint, blacklist, pause, set fees, set max tx/wallet, exclude-from-fee) | 4-byte selector scan of runtime bytecode + known signature table; presence = WARNING, not proof of abuse |
| upgradeability | EIP-1967 / EIP-1822 / OpenZeppelin admin slots via `eth_getStorageAt` |
| transfer tax / honeypot / trading restrictions | **read-only buy→sell simulation via `eth_call` with state overrides**: a small simulator contract's bytecode is placed at a throwaway address in the call's override set, funded with virtual ETH, and performs WETH→token→WETH directly against the pair, returning amounts. Computes buy tax, sell tax, transfer failure. Nothing is signed or broadcast. If the provider does not support state overrides → UNKNOWN. |
| liquidity concentration / lock evidence | LP token (V2) holders: share burned (0x0/0x…dEaD), held by configured known locker contracts, or held by deployer (WARNING). V3 LP NFTs: lock evidence UNKNOWN unless positions held by known lockers. |
| holder concentration | Transfer-event index from creation block (feasible for new tokens). For older tokens without a holder-data adapter → UNKNOWN. |
| verification status | optional Etherscan-compatible adapter (`FABLE_ETHERSCAN_API_KEY`); without it → UNKNOWN. Verified source is recorded as informational only, never as a positive safety signal. |
| suspicious owner activity | owner/deployer transfers to many fresh wallets, LP removal, privileged function calls observed in tx history of the token |

Summary output: counts per status plus a **risk score** (0–100, higher = riskier, heuristic). UI wording: "No verified risks detected by the checks that could run" — never "safe".

### 1.9 Candles

Built from decoded swaps: price = executed WETH/token ratio per swap (decimal-adjusted), OHLC per bucket by **block timestamp**, volume in ETH. Buckets with no trades are carried forward as flat candles with zero volume (flag `synthetic=true`) so indicators are well-defined; the trend engine can be configured to require a minimum fraction of non-synthetic candles. A candle is **closed** when a block with timestamp ≥ bucket end is confirmed. Reorgs invalidate and rebuild affected buckets.

### 1.10 Risk manager

Pure function `evaluate(proposal, portfolio_state, limits, market_state) -> RiskDecision` with per-rule pass/fail and reason. All limits configurable (DB-backed `StrategyConfiguration` with env defaults):

- max position size (ETH and % of equity), max portfolio exposure %, max concurrent positions,
- max daily simulated loss (realized + unrealized since 00:00 UTC; breach ⇒ block new entries for the day),
- max token concentration %, min liquidity (ETH depth), max slippage assumption (quote-based impact + buffer),
- signal expiry, minimum data quality, maximum security risk score, **emergency stop** (global kill switch persisted in DB; blocks new approvals and optionally force-closes simulated positions).

Position size = min(fixed fraction of equity, risk-per-trade / stop distance, liquidity cap such that price impact ≤ max slippage). Any failing mandatory rule ⇒ `REJECTED` with the list of failures.

### 1.11 Decision engine

```
inputs: sniper: EngineSignal | None, trend: EngineSignal | None, security: SecurityReport, risk_limits
1. data validation  → INSUFFICIENT_DATA if both signals are INSUFFICIENT or price/liquidity UNKNOWN
2. security gate    → REJECTED if any VERIFIED_RISK, or risk score > max
3. classification   → SNIPER | TREND | HYBRID (both qualified within HYBRID_WINDOW) | REJECTED
4. strategy score   → weighted combination, documented components; HYBRID uses configured weights
5. risk evaluation  → sizing + constraints (1.10)
6. proposal         → Approval(status=PENDING, expires_at=min(signal expiries, now+APPROVAL_TTL))
```

The engines' internal calculations are never merged; the decision engine reads only their normalized outputs. Every decision (including rejections) is persisted, so "number of rejected signals" is measurable.

### 1.12 Approval workflow

State machine (`approval.status`): `PENDING → APPROVED | REJECTED | EXPIRED`; terminal states are immutable.

- **Approve**: `POST /approvals/{id}/approve` with `Idempotency-Key` header. Inside one transaction: `UPDATE approval SET status='APPROVED' … WHERE id=? AND status='PENDING' AND expires_at > now`. If 0 rows → return the existing decision (same key) or `409`. Then a **fresh quote** is taken at the current block; if the price moved more than `MAX_SLIPPAGE` from the proposal, or risk limits now fail, the order is created with status `REJECTED_AT_FILL` and the reason. Unique constraint `paper_order(approval_id)` makes duplicate positions impossible even under concurrent requests.
- **Reject**: requires a reason (enum + free text).
- **Expire**: background sweeper every 5 s; also enforced lazily in the approve query.
- Every transition writes an `audit_log` row (actor, action, before/after, request id, idempotency key).
- No code path from approval reaches the RPC client except read-only quoting.

### 1.13 Paper trading engine

- Fill model: the fill is computed from the **pool state at a block after approval** (`FILL_LATENCY_BLOCKS`, default 1) using the adapter's exact quote, then: DEX fee (in quote), token transfer tax (from simulation), additional adverse slippage buffer (configurable bps), gas = `gas_units[adapter, side] × (baseFee + priorityFee)` from `eth_feeHistory`. **Fills never use the last displayed price.**
- Orders: market buy, market sell, partial sell (fraction or amount).
- Position: quantity (raw int + decimals), average entry (weighted, fees capitalised into cost basis — documented), realized P&L on sells (average-cost method), unrealized P&L marked to the **executable exit quote** (what selling the whole position would return), not to mid price.
- Exits monitored per new block for open positions: stop-loss, take-profit, trailing stop, max holding time/expiry. Triggered exits fill at the quote (gaps are realistic: a stop can fill far below its level).
- Cash ledger: every movement is a `transaction` row (`DEPOSIT`, `BUY`, `SELL`, `FEE`, `GAS`); cash balance is the ledger sum. Invariant (property-tested): `equity = initial_capital + Σ realized_pnl + Σ unrealized_pnl` where fees and gas are inside realized/cost basis.

### 1.14 Analytics and backtesting

Analytics: total virtual equity, realized vs unrealized (always shown separately), total return, win rate, average win/loss, profit factor, max drawdown (from `portfolio_snapshot` series), average holding time, rejected-signal counts by reason, breakdowns by strategy and token, expectancy, number of trades (with a "low sample size" warning below N=30).

Backtesting: replays stored candles/swaps through the **same engine classes** and the **same fill model** (simulated against historical reserves when available, else candle-based model with explicit slippage assumption — reported as lower fidelity). Features: configurable period, fees/slippage/gas assumptions, sizing, train/test split (out-of-sample), walk-forward (rolling windows; parameters chosen on in-sample, evaluated on next out-of-sample window), strategy comparison table. Every report includes a **limitations** block: data coverage, synthetic-candle %, survivorship bias (only tokens FABLE indexed; tokens that rugged before indexing are absent), fill-model fidelity, and the statement that past simulated performance does not predict future results.

---

## 2. Component dependency diagram

Arrows mean "depends on / calls". There are no cycles; engines depend only on `domain`.

```mermaid
flowchart TD
    subgraph Frontend
        UI[React UI] -->|REST + WS| API
    end

    API[fable.api<br/>FastAPI routers + WS hub] --> SVC
    APP[fable.app<br/>composition root] --> API
    APP --> SVC
    APP --> WRK

    subgraph SVC[Services]
        DISC[DiscoveryService]
        SIG[SignalService]
        APR[ApprovalService]
        PAP[PaperTradingService]
        PORT[PortfolioService]
        ANA[AnalyticsService]
        BT[BacktestService]
    end

    WRK[Workers<br/>BlockWatcher · LogIngestor · PriceUpdater · ExpirySweeper · ExitMonitor] --> BUS[EventBus]
    WRK --> CHAIN
    BUS --> SVC

    SIG --> SNP[Sniper engine]
    SIG --> TRD[Trend engine]
    SIG --> SEC[Security engine]
    SIG --> DEC[Decision engine]
    DEC --> RSK[Risk manager]
    APR --> RSK
    PAP --> FILL[Fill model]
    BT --> SNP
    BT --> TRD
    BT --> FILL
    TRD --> IND[Indicators]

    SEC -->|ContractInspector protocol| CHAIN
    FILL -->|QuoteProvider protocol| CHAIN
    DISC --> CHAIN

    subgraph CHAIN[fable.chain]
        RPC[RpcClient<br/>allowlist · rate limit · failover] 
        V2[UniswapV2Adapter] --> RPC
        V3[UniswapV3Adapter] --> RPC
        META[TokenMetadataReader] --> RPC
        REORG[ReorgTracker]
    end

    SVC --> REPO[fable.db repositories] --> DB[(SQLite / Alembic)]

    SNP --> DOM[fable.domain]
    TRD --> DOM
    SEC --> DOM
    DEC --> DOM
    RSK --> DOM
    FILL --> DOM
    IND --> DOM
```

Dependency rules (checked by an `import-linter` contract in CI):

- `fable.domain` imports nothing from FABLE.
- `fable.engines.*` import only `fable.domain` and `fable.indicators`; never each other, never `fable.db`/`fable.chain`/`fable.api`.
- `fable.api` imports only `fable.services` and `fable.domain`.
- Only `fable.app` wires concrete implementations.

---

## 3. Database schema

### 3.1 Conventions

- All tables: `id INTEGER PK`, `created_at`, `updated_at` (UTC, timezone-aware, set by DB default + ORM).
- **Decimals** stored as `TEXT` via a `DecimalText` `TypeDecorator` (SQLite's `NUMERIC` affinity silently converts to float, losing precision). Raw uint256 amounts stored as `TEXT` via `UInt256Text`. Aggregations over money are done in Python, not SQL `SUM`. On PostgreSQL, the same decorators map to `NUMERIC(78,0)` / `NUMERIC(60,30)`.
- Addresses stored lowercase hex, `CHECK(length(address)=42)`, displayed EIP-55 checksummed.
- Enums stored as `TEXT` with `CHECK` constraints.
- `chain_id` column on chain-derived tables (always 1 in v1) so multi-chain is a data change, not a schema rewrite.
- Migrations: Alembic, one revision per phase; `render_as_batch=True` for SQLite ALTERs.

### 3.2 Entity-relationship overview

```mermaid
erDiagram
    TOKEN ||--o{ TRADING_PAIR : "base/quote"
    TRADING_PAIR ||--o{ MARKET_SNAPSHOT : has
    TRADING_PAIR ||--o{ CANDLE : has
    TRADING_PAIR ||--o{ SWAP : has
    TRADING_PAIR ||--o{ LIQUIDITY_EVENT : has
    TOKEN ||--o{ SECURITY_ASSESSMENT : has
    TRADING_PAIR ||--o{ SIGNAL : has
    STRATEGY_CONFIGURATION ||--o{ SIGNAL : "produced by"
    SIGNAL ||--o| APPROVAL : proposes
    SECURITY_ASSESSMENT ||--o{ APPROVAL : "referenced by"
    APPROVAL ||--o| PAPER_ORDER : creates
    PAPER_ORDER ||--o{ TRANSACTION : fills
    POSITION ||--o{ PAPER_ORDER : has
    POSITION ||--o{ TRANSACTION : has
    TRADING_PAIR ||--o{ POSITION : on
    BACKTEST_RUN ||--o{ BACKTEST_TRADE : has
```

### 3.3 Tables

**Chain bookkeeping**

| Table | Columns (beyond id/timestamps) | Constraints / indexes |
|---|---|---|
| `block_cursor` | chain_id, number, hash, parent_hash, timestamp, status (`TENTATIVE`/`CONFIRMED`/`ORPHANED`) | UQ(chain_id, number, hash); IX(chain_id, number) |
| `ingestion_checkpoint` | chain_id, stream (e.g. `v2_factory`, `pool_logs`), last_block | UQ(chain_id, stream) |
| `chain_event` | chain_id, block_number, block_hash, tx_hash, log_index, address, topic0, data_json, removed (bool), status | **UQ(chain_id, tx_hash, log_index, block_hash)**; IX(block_number); IX(address, topic0) |

**Market data**

| Table | Columns | Constraints / indexes |
|---|---|---|
| `token` | chain_id, address, symbol, name, decimals, total_supply_raw, metadata_status (JSON per field), is_quote_asset, deployer_address, first_seen_block | UQ(chain_id, address); IX(symbol) |
| `trading_pair` | chain_id, dex (`uniswap_v2`/`uniswap_v3`), address, base_token_id FK, quote_token_id FK, fee_tier (V3), created_block, created_at_chain, initial_liquidity_quote, tracking_state (`SNIPER`/`TREND`/`WATCHLIST`/`ARCHIVED`), discovery_status (`TENTATIVE`/`CONFIRMED`/`REMOVED`), data_status | UQ(chain_id, address); IX(tracking_state); IX(created_block) |
| `swap` | pair_id FK, chain_event_id FK (unique), block_number, block_time, tx_hash, side (`BUY`/`SELL`), base_amount_raw, quote_amount_raw, price_quote (Decimal), trader_address, removed | IX(pair_id, block_time); UQ(chain_event_id) |
| `liquidity_event` | pair_id FK, chain_event_id FK (unique), kind (`MINT`/`BURN`/`SYNC`), amounts, block_number, removed | IX(pair_id, block_number) |
| `market_snapshot` | pair_id FK, block_number, taken_at, price_quote, price_usd, liquidity_quote, depth_2pct_quote, volume_5m/1h/24h, buys/sells 5m/1h/24h, unique_buyers_1h, tx_count_24h, fdv_quote_est, holder_top10_pct, data_status, missing (JSON) | IX(pair_id, taken_at) |
| `candle` | pair_id FK, timeframe (`1m`/`5m`/`15m`/`1h`), open_time, open, high, low, close, volume_quote, trade_count, synthetic (bool), closed (bool) | **UQ(pair_id, timeframe, open_time)**; IX(pair_id, timeframe, open_time) |

**Analysis**

| Table | Columns | Constraints / indexes |
|---|---|---|
| `security_assessment` | token_id FK, pair_id FK nullable, block_number, risk_score, findings (JSON list of {check, status, evidence, explanation}), counts_by_status (JSON), checks_unavailable (JSON), engine_version | IX(token_id, created_at) |
| `strategy_configuration` | name, engine (`SNIPER`/`TREND`/`DECISION`/`RISK`), version, params (JSON), params_hash, is_active, created_by | UQ(name, version); partial-unique active per name |
| `signal` | pair_id FK, strategy_configuration_id FK, engine (`SNIPER`/`TREND`), classification (`SNIPER`/`TREND`/`HYBRID`/`REJECTED`/`INSUFFICIENT_DATA`), direction, score, components (JSON), entry_rationale (JSON), supporting_metrics (JSON), missing (JSON), warnings (JSON), rejection_reasons (JSON), data_quality, observed_block, expires_at, security_assessment_id FK, decision_group_id (links SNIPER+TREND inputs of one decision) | IX(pair_id, created_at); IX(classification); IX(expires_at) |

**Workflow and trading**

| Table | Columns | Constraints / indexes |
|---|---|---|
| `approval` | signal_id FK (unique), status (`PENDING`/`APPROVED`/`REJECTED`/`EXPIRED`), strategy, reference_price, proposed_entry, est_fees_quote, est_gas_quote, est_slippage_bps, suggested_size_quote, stop_loss, take_profit, security_assessment_id FK, risk_score, risk_checks (JSON), explanation, expires_at, decided_at, decided_by, rejection_reason_code, rejection_note, idempotency_key | UQ(signal_id); UQ(idempotency_key) where not null; IX(status, expires_at) |
| `position` | pair_id FK, strategy, status (`OPEN`/`CLOSED`), qty_raw, avg_entry_price, cost_basis_quote, realized_pnl_quote, stop_loss, take_profit, trailing_stop_pct, opened_at, closed_at, expires_at, close_reason | IX(status); IX(pair_id) |
| `paper_order` | approval_id FK (**unique**, nullable for exit orders), position_id FK, side (`BUY`/`SELL`), type (`MARKET`), trigger (`APPROVAL`/`STOP_LOSS`/`TAKE_PROFIT`/`TRAILING`/`EXPIRY`/`MANUAL`/`EMERGENCY`), requested_qty/notional, status (`FILLED`/`REJECTED_AT_FILL`), fill_block, fill_price, quote_snapshot (JSON), reject_reason | UQ(approval_id); IX(position_id) |
| `transaction` | order_id FK nullable, position_id FK nullable, kind (`DEPOSIT`/`BUY`/`SELL`/`FEE`/`GAS`/`ADJUSTMENT`), quote_amount (signed Decimal), base_qty_raw (signed), price, block_number, note | IX(position_id); IX(created_at) |
| `portfolio_snapshot` | taken_at, cash_quote, positions_value_quote, equity_quote, equity_usd, realized_pnl_quote, unrealized_pnl_quote, open_positions, eth_usd | IX(taken_at) |
| `system_state` | key (e.g. `emergency_stop`, `daily_loss_lock`), value (JSON) | UQ(key) |
| `audit_log` | actor, action, entity_type, entity_id, before (JSON), after (JSON), request_id, idempotency_key, ip | IX(entity_type, entity_id); IX(created_at); **append-only** (no UPDATE/DELETE path in repositories; SQLite trigger raising on UPDATE/DELETE) |

**Backtesting**

| Table | Columns |
|---|---|
| `backtest_run` | name, engine/config refs, period_start/end, mode (`SIMPLE`/`OOS`/`WALK_FORWARD`), assumptions (JSON), status, metrics (JSON), limitations (JSON) |
| `backtest_trade` | run_id FK, pair_id FK, entry/exit time & price, qty, fees, gas, pnl, window_index, sample (`IN`/`OUT`) |

---

## 4. API specification

Base path `/api/v1`. JSON. Errors use RFC 9457 problem details: `{type, title, status, detail, instance, errors?}`. Every response carries `X-Request-ID`. Pagination: `?limit=&cursor=` (opaque cursor). Monetary fields are **strings** (Decimal) to avoid JS float loss, with a sibling `*_usd` where relevant.

Authentication: the server binds to `127.0.0.1` by default. Mutating endpoints require `Authorization: Bearer <FABLE_API_TOKEN>` when the token is configured (required if binding to a non-loopback interface; the app refuses to start otherwise). CORS limited to the configured frontend origin.

### System
| Method | Path | Description |
|---|---|---|
| GET | `/system/status` | version, mode=`PAPER_ONLY`, providers health (no URLs), head block, lag, worker states, emergency stop, DB status |
| GET | `/system/health` | liveness (200/503) |
| POST | `/system/emergency-stop` | `{enabled: bool, close_positions: bool, reason}` — audited |

### Tokens & scanner
| Method | Path | Description |
|---|---|---|
| GET | `/tokens` | discovered pairs: filters `tracking_state`, `dex`, `min_liquidity`, `max_age`, `data_status`, sort |
| GET | `/tokens/{chain_address}` | token metadata + pairs + latest snapshot + latest security assessment |
| GET | `/pairs/{pair_id}` | pair details, metrics windows |
| GET | `/pairs/{pair_id}/candles` | `?timeframe=5m&from=&to=` — only real (and flagged synthetic) candles |
| GET | `/pairs/{pair_id}/swaps` | recent swaps |
| GET | `/tokens/{address}/security` | latest assessment with findings |
| POST | `/tokens/{address}/security/refresh` | re-run assessment (rate-limited) |

### Signals
| Method | Path | Description |
|---|---|---|
| GET | `/signals` | filters `classification`, `engine`, `pair_id`, `since`, `active_only` |
| GET | `/signals/{id}` | full explanation: components, rationale, missing, warnings |

### Approvals
| Method | Path | Description |
|---|---|---|
| GET | `/approvals?status=PENDING` | pending (default) or history |
| GET | `/approvals/{id}` | full proposal incl. security + risk checks |
| POST | `/approvals/{id}/approve` | header `Idempotency-Key` (required); optional `{size_override_quote}` (must still pass risk). → `200 {approval, order, position}`; `409` if not pending; `410` if expired; `422` if risk now fails (order recorded as `REJECTED_AT_FILL`) |
| POST | `/approvals/{id}/reject` | `{reason_code, note}` → `200`; `409` if not pending |

### Paper trading & portfolio
| Method | Path | Description |
|---|---|---|
| GET | `/positions?status=OPEN` | positions with unrealized P&L (exit-quote based), stops |
| GET | `/positions/{id}` | details + orders + transactions |
| POST | `/positions/{id}/close` | `{fraction}` manual simulated (partial) exit, idempotency key |
| PATCH | `/positions/{id}` | update stop-loss / take-profit / trailing |
| GET | `/portfolio` | cash, positions value, equity (ETH & USD), realized/unrealized, exposure |
| GET | `/portfolio/history` | snapshots series for equity curve |
| GET | `/transactions` | ledger, filters by kind/position/date |
| POST | `/portfolio/reset` | reset paper account to configured capital (audited, requires confirmation token) |

### Analytics & backtesting
| Method | Path | Description |
|---|---|---|
| GET | `/analytics/summary` | metrics in 1.14, `?from=&to=&strategy=` |
| GET | `/analytics/by-strategy`, `/analytics/by-token` | breakdowns |
| GET | `/analytics/rejections` | counts by reason |
| POST | `/backtests` | start run `{config_id, period, mode, assumptions}` → `202 {run_id}` |
| GET | `/backtests`, `/backtests/{id}`, `/backtests/{id}/trades` | results + limitations |

### Settings
| Method | Path | Description |
|---|---|---|
| GET | `/settings` | effective non-secret settings + active strategy configurations (secrets shown only as `configured: true/false`) |
| PUT | `/settings/risk` | update risk limits (validated, versioned, audited) |
| PUT | `/settings/strategies/{name}` | new config version for an engine |

### WebSocket `/api/v1/ws`

Server → client messages `{type, ts, data}`:
`system.status`, `block.new`, `pair.discovered`, `market.snapshot` (subscribed pairs only), `signal.created`, `approval.created`, `approval.updated`, `order.filled`, `position.updated`, `portfolio.updated`, `alert` (risk/emergency).
Client → server: `{"op":"subscribe","topics":["pair:123"]}`. Heartbeat every 15 s; client reconnects with backoff and refetches REST state (WS is a notification channel; REST is the source of truth).

---

## 5. Project folder structure

```
fable/
├── README.md
├── docker-compose.yml
├── .env.example                      # no real secrets
├── docs/
│   ├── PHASE1_DESIGN.md              # this document
│   ├── adr/                          # architecture decision records
│   └── runbook.md
├── backend/
│   ├── pyproject.toml                # uv, ruff, mypy, pytest, import-linter config
│   ├── uv.lock
│   ├── alembic.ini
│   ├── migrations/                   # Alembic env + versions/
│   ├── src/fable/
│   │   ├── __init__.py               # __version__ = "1.0.0"
│   │   ├── app.py                    # composition root, FastAPI factory, lifespan
│   │   ├── config.py                 # Settings (pydantic-settings)
│   │   ├── logging.py                # structlog setup + redaction
│   │   ├── domain/                   # enums, value objects, signal/proposal/fill models, money.py
│   │   ├── events/                   # EventBus + domain event types
│   │   ├── chain/
│   │   │   ├── rpc.py                # RpcClient: allowlist, rate limit, retry, breaker, failover
│   │   │   ├── providers.py
│   │   │   ├── blocks.py             # BlockWatcher, ReorgTracker
│   │   │   ├── logs.py               # LogIngestor, adaptive getLogs
│   │   │   ├── abi/                  # minimal ABIs (ERC20, V2 pair/factory, V3 pool/factory/quoter, multicall, chainlink)
│   │   │   ├── tokens.py             # metadata reader
│   │   │   ├── pricing.py            # ETH/USD feed, gas oracle
│   │   │   ├── simulator/            # sell-simulation contract source (.sol) + compiled bytecode + runner
│   │   │   └── dex/{base.py, uniswap_v2.py, uniswap_v3.py}
│   │   ├── indicators/               # rsi.py, macd.py, ema.py, atr.py, volume.py, levels.py
│   │   ├── engines/
│   │   │   ├── sniper/  trend/  security/  risk/  decision/
│   │   │   └── rules.py              # safe declarative rule evaluator
│   │   ├── trading/                  # fill_model.py, ledger.py, positions.py (pure accounting)
│   │   ├── services/                 # discovery, signals, approvals, paper, portfolio, analytics, backtest
│   │   ├── workers/                  # supervisor + workers
│   │   ├── db/
│   │   │   ├── types.py              # DecimalText, UInt256Text, Address
│   │   │   ├── models.py
│   │   │   ├── session.py
│   │   │   └── repositories/
│   │   └── api/
│   │       ├── deps.py  errors.py  auth.py  ws.py
│   │       ├── schemas/
│   │       └── routers/{system,tokens,signals,approvals,positions,portfolio,analytics,backtests,settings}.py
│   └── tests/
│       ├── unit/                     # indicators, engines, risk, accounting, fill model, rules
│       ├── integration/              # services + DB + FakeChain, API via httpx AsyncClient
│       ├── fixtures/                 # recorded logs, reference indicator values
│       ├── fakes/fake_chain.py       # scripted chain: blocks, logs, reorgs, outages
│       └── fork/                     # optional: anvil mainnet-fork tests (marker `fork`)
├── frontend/
│   ├── package.json  vite.config.ts  tailwind.config.ts  tsconfig.json
│   └── src/
│       ├── main.tsx  App.tsx  routes.tsx
│       ├── api/                      # typed client (generated from OpenAPI), ws client
│       ├── components/               # Layout, StatCard, DataTable, PriceChart, StatusBadge, FindingList…
│       ├── pages/{Overview,Scanner,Signals,Approvals,Positions,Analytics,Settings}.tsx
│       ├── hooks/  lib/format.ts (decimal-safe formatting)
│       └── styles/
└── .github/workflows/ci.yml          # (repo root) lint, type-check, tests for both apps
```

---

## 6. Data flow

### 6.1 Discovery → signal → proposal

1. `BlockWatcher` receives head N, verifies parent hash (reorg check), records `block_cursor`, publishes `BlockReceived`.
2. `LogIngestor` fetches logs for blocks ≤ N from factory addresses and from tracked pools; inserts `chain_event` idempotently; publishes `RawLogs`.
3. Adapters decode: `PairCreated` → `DiscoveryService` registers `token`/`trading_pair` (TENTATIVE), reads metadata (multicall), queues a security assessment. `Swap`/`Sync`/`Mint`/`Burn` → `swap`/`liquidity_event` rows.
4. `MarketDataService` updates rolling metrics, writes `market_snapshot` (throttled), updates candles; on candle close publishes `CandleClosed`.
5. After `CONFIRMATIONS` blocks the pair becomes CONFIRMED.
6. `SignalService` (on snapshot for sniper-tracked pairs; on `CandleClosed` for trend pairs) builds input snapshots from the DB, runs `SniperEngine` / `TrendEngine`, gets latest `SecurityReport`, calls `DecisionEngine` → persists `signal` rows (including REJECTED / INSUFFICIENT_DATA).
7. For qualifying decisions, `RiskManager` sizes and checks; `ApprovalService` creates `approval(PENDING)`, publishes `ApprovalCreated` → WebSocket → UI alert.

### 6.2 Approval → simulated fill → position lifecycle

1. User clicks APPROVE; UI sends `POST /approvals/{id}/approve` with a UUID idempotency key generated once per dialog.
2. `ApprovalService` atomically transitions PENDING→APPROVED (or returns the existing result), writes audit log.
3. `PaperTradingService` requests a fresh quote at head+latency, recomputes risk; on pass creates `paper_order(FILLED)`, `position(OPEN)`, ledger `transaction`s (BUY, FEE, GAS); on fail `REJECTED_AT_FILL` with reason.
4. `ExitMonitor` on each block re-quotes open positions (exit quote), updates unrealized P&L, triggers SL/TP/trailing/expiry → SELL order with fill computed the same way.
5. `PortfolioService` writes `portfolio_snapshot` every block-interval (throttled, default 1/min) → analytics and drawdown.

### 6.3 Failure paths

- RPC outage → providers fail over; if all down: status OFFLINE, signals paused, positions marked STALE, approvals return `503 quote unavailable`. Nothing is filled on stale data.
- Reorg → affected events marked removed, candles/snapshots rebuilt; a pending approval whose pair creation was orphaned is auto-expired with reason `REORGED`.
- Expired approval → sweeper sets EXPIRED; late approve returns `410`.

---

## 7. Development roadmap

| Phase | Deliverables | Acceptance criteria |
|---|---|---|
| **1** Architecture | This document | Approved by you |
| **2** Backend foundation & DB | project scaffold, config, logging/redaction, all models + types + first Alembic migration, repositories, EventBus, FastAPI app with `/system/*`, CI | `alembic upgrade head` on empty DB; Decimal round-trip exact; audit log immutable; `/system/health` 200; ruff+mypy strict clean; tests green |
| **3** Chain layer & discovery | RpcClient (allowlist, limiter, retry, breaker, failover), BlockWatcher + reorg, LogIngestor, V2/V3 adapters, metadata reader, ETH/USD + gas oracle, DiscoveryService, swaps → snapshots → candles; `/tokens`, `/pairs` endpoints | with a real RPC URL: discovers new mainnet pairs live and back-fills a block range; FakeChain tests for reorg, duplicates, outage, malformed metadata; forbidden-method test passes |
| **4** Sniper & Trend | indicators, rule evaluator, both engines, normalized signals | indicator tests vs reference fixtures (tolerance 1e-9); no-look-ahead test; engines run on recorded fixtures deterministically |
| **5** Security, Risk, Decision | security checks incl. state-override sell simulation, risk manager, decision engine; `/signals` | each check has positive/negative/unknown tests; decision classification table fully covered; simulator verified on an anvil fork against a known taxed token (optional fork test) |
| **6** Alerts & approvals | ApprovalService, sweeper, audit, WS hub, `/approvals` | concurrent approve test (N=50 parallel) creates exactly one order; expired → 410; all actions audited |
| **7** Paper trading & portfolio | fill model, ledger, positions, exits, portfolio snapshots, emergency stop | hypothesis invariants on accounting; partial exit maths; SL gap fills; fees & gas booked |
| **8** Analytics & backtesting | metrics, backtest runner, OOS, walk-forward, comparison, limitations report | metrics vs hand-computed fixtures; backtest and live paths share engine + fill code; look-ahead test on replay |
| **9** Frontend | 7 pages, live WS updates, charts from real candles, approvals UX | typecheck/lint/tests green; no hardcoded data; empty/loading/error/stale states; works against running backend |
| **10** Integration & release | docker-compose, docs, runbook, e2e smoke (Playwright), v1.0.0 tag | fresh clone → `docker compose up` → live data with user's RPC; full test suite green; known-limitations list published |

Each phase begins with plan/dependencies/acceptance/risks and ends with a test run and a report of what is complete and what is not.

---

## 8. Risk and security assessment

### 8.1 Safety / security controls

| Threat | Control |
|---|---|
| Accidental real transaction | RPC method allowlist (send/sign methods rejected before I/O); no key material type exists in config; import-lint forbids `eth_account` signing/`Account` usage and `w3.eth.send_*`; tests for all three; README states paper-only. `eth_call` state overrides are executed by the node in a throwaway context and cannot change chain state. |
| Credential leakage | RPC URLs/API keys as `SecretStr`; logging processor redacts URLs, query strings and anything matching key patterns; `/system/status` reports provider *names* only; frontend never receives URLs; `.env` git-ignored; `.env.example` only. |
| Unauthorised approvals if exposed on a network | loopback bind by default; bearer token required for non-loopback; CORS allowlist; rate-limited mutating endpoints. |
| Duplicate/double fills | idempotency key + conditional state update + `UQ(paper_order.approval_id)`. |
| Malicious token data (XSS via token name/symbol) | metadata treated as untrusted: length-limited, control chars stripped, rendered as text only in React (no `dangerouslySetInnerHTML`). |
| Supply chain | pinned lockfiles, minimal deps, `pip-audit`/`npm audit` in CI. |
| Seed phrases / private keys | never requested, never accepted; no input field for them exists. |

### 8.2 Technical and data risks (honest limitations)

| Risk | Impact | Mitigation / disclosure |
|---|---|---|
| RPC rate limits & `eth_getLogs` limits (free tiers) | missed events, lag | adaptive ranges, budgets per tracked pair, tracking-window policy, lag shown in UI. Recommend a paid tier or own node for continuous operation. |
| Providers without WS or without state-override support | slower discovery; sell simulation UNKNOWN | polling fallback; UNKNOWN surfaced prominently, sniper gate configurable to require simulation. |
| **Paper fills are optimistic for sniping** | Real sniping competes with bots, private orderflow, MEV sandwiching and block-0 snipers. Paper results will overstate achievable performance. | `FILL_LATENCY_BLOCKS`, adverse-slippage buffer, and a persistent UI banner on Sniper analytics stating this. MEV is not modelled in v1. |
| Holder data for older tokens | concentration UNKNOWN | explicit UNKNOWN; optional adapter interface for an indexer. |
| Swap direction/volume noise (routers, aggregators, wash trading) | inflated buy pressure | unique-trader metrics, cap per-trader contribution; noted as heuristic. |
| Selector-based permission detection | false positives (unused functions) and negatives (obfuscated/proxy logic) | WARNING not VERIFIED_RISK; proxy detection; explanation text says so. |
| Synthetic candles in illiquid pairs | indicator distortion | flagged; min real-candle fraction gate. |
| Survivorship bias in backtests | overstated results | limitations block in every report. |
| SQLite write contention | latency spikes | WAL, single writer task for chain ingestion, short transactions; PostgreSQL path documented. |
| Chain reorgs deeper than window | inconsistent data | window configurable (64 default ≫ observed post-Merge reorg depth); deeper reorg triggers full rescan of the window and an alert. |

### 8.3 Non-goals for v1

Live trading, wallets, other chains, non-WETH quote pairs (stretch: stablecoins), MEV simulation, mempool monitoring, mobile app, multi-user accounts.

---

## 9. Testing strategy

| Level | Scope | Tools |
|---|---|---|
| Unit | indicators (reference fixtures computed independently, including warm-up/seed behaviour and edge cases: flat series, NaN-free with <period data → `INSUFFICIENT`), rule evaluator, sniper/trend components & gates, security check classification, risk rules, position sizing, fee/gas/slippage maths, V2 `getAmountOut`, V3 price from `sqrtPriceX96`, average-cost & partial exits, analytics metrics | pytest, hypothesis |
| Property | accounting invariants (equity identity, cash never negative unless configured, qty never negative), idempotent ingestion (re-ingesting any log set yields identical DB), reorg (apply → reorg → reapply = same as canonical chain only) | hypothesis |
| Integration | services + real SQLite (temp file) + **FakeChain** provider implementing the same protocol as web3 (scripted blocks, logs, reverts, rate-limit errors, timeouts, reorgs, `removed` logs); API via `httpx.AsyncClient` + WS test client | pytest-asyncio |
| Concurrency | 50 parallel approve requests on one approval → exactly one order; approve vs. expiry race; approve vs. emergency stop | asyncio.gather on API |
| Edge cases | missing data, invalid metadata (bytes32, reverts, decimals=255), all RPC providers down, duplicate events, delayed/stale prices, failed Chainlink feed, expired alerts, extreme price moves (±99.9% between signal and fill), zero-liquidity pools | parametrised tests |
| Safety | forbidden RPC methods raise; import-lint contract; no secrets in log output (capture logs, assert redaction) | pytest, import-linter |
| Migrations | upgrade from empty; downgrade/upgrade round-trip per revision | alembic + pytest |
| Fork (optional) | anvil mainnet fork: adapters, QuoterV2, state-override simulator against real tokens | `pytest -m fork`, needs `FABLE_FORK_RPC_URL`; skipped otherwise (reported, not silently passing) |
| Frontend | components & formatting (decimal strings), API client, approval dialog idempotency, page states | Vitest + Testing Library |
| E2E smoke | backend with FakeChain seed + frontend; discover → signal → approve → position | Playwright (Phase 10) |

Coverage target: ≥ 90% lines for `domain`, `indicators`, `engines`, `trading`; ≥ 80% overall. CI runs ruff, mypy `--strict`, import-linter, pytest (excluding `fork`), frontend lint/typecheck/test.

---

## 10. Initial implementation plan (Phase 2, after approval)

**Plan**
1. Scaffold `fable/backend` with `uv`, `pyproject.toml` (ruff, mypy strict, pytest, import-linter contracts from §2), `fable/.env.example`, `.gitignore`.
2. `config.py` (all settings in this doc with defaults and validation, secrets as `SecretStr`, refuse non-loopback bind without API token).
3. `logging.py` with structlog JSON + redaction processor; request-ID middleware.
4. `domain/`: enums, `money.py` (Decimal context, quantisation helpers, `to_raw`/`from_raw`), core value objects.
5. `db/types.py` (`DecimalText`, `UInt256Text`, `Address`), `db/models.py` (all tables §3), `session.py` (async engine, WAL + foreign_keys pragmas), Alembic initial migration, audit-log immutability trigger.
6. Repositories for each aggregate with the conditional-update helpers needed later.
7. `events/` in-process EventBus (typed, async, bounded queues, error isolation per subscriber — exceptions logged with context, never swallowed).
8. `app.py` composition root + lifespan + `/api/v1/system/health` and `/system/status` (chain section reports `NOT_CONFIGURED` until Phase 3), problem-details error handlers.
9. GitHub Actions CI.

**Dependencies**: Python 3.13, uv (installable from PyPI), no RPC needed for Phase 2.

**Acceptance criteria**: see roadmap row 2, plus: every table has the documented FKs/indexes (asserted by a schema test), and the app starts and serves health with an empty `.env`.

**Potential problems**: SQLite ALTER limitations (batch mode), timezone handling in SQLite (store UTC ISO strings via a `UTCDateTime` decorator), web3.py/Python 3.13 wheel availability (verified at install time in Phase 3; fallback: pin the latest compatible release).

---

## 11. Decisions requiring your input

1. **Accounting currency**: ETH books with USD display (recommended), or USD books?
2. **RPC provider(s)** you will use (Alchemy, Infura, QuickNode, own node…) and whether a WebSocket endpoint is available. This determines default rate limits; FABLE remains provider-agnostic.
3. **Etherscan API key** available? Without it, contract verification status is UNKNOWN.
4. **Default trend timeframe**: 15m (recommended for DEX tokens) or 1h.
5. **Starting virtual capital** default (proposal: 10 ETH).
6. **Repository layout**: FABLE lives in `fable/` and does not use or modify the existing root files (`index.html`, `app.js`, `styles.css`), which are unrelated to this project. Keep it that way, or move FABLE to its own repository?
