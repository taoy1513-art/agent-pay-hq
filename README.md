# ⭐ Agent Pay HQ — multi-agent payroll on Stellar

**Stellar Hacks: Full Orbit entry.** A multi-agent headquarters that doesn't just
*talk* about delegation — it **pays its agents on Stellar**. Describe a job, the
Captain routes it to specialists, Shield checks the budget, and one atomic
multi-operation transaction pays the whole crew in XLM, with the job memo
on-chain and a full audit log. A milestone can be placed in a native claimable
balance and claimed by its intended lead agent (the unconditional testnet
predicate does not enforce delivery).

Zero backend. Wallets are generated in the visitor's browser, funded on testnet
via Friendbot, and signed locally — secret keys never leave the tab and are
never stored.

## Who it's for

Teams and builders experimenting with **agent payments** (the x402 / MPP track
Stellar shipped in 2026): anyone who wants a working, inspectable pattern for
"an orchestrator hires specialist agents and settles in one transaction,
with guardrails and receipts", without running a server or custodying keys.

## What actually runs (verified on testnet)

- **Routing & budget split** (`core.js`, pure logic, unit-tested): skill-keyword
  routing to Scout / Forge / Pixel / Ledger, Captain coordination and Shield
  review always included; budget split proportional to score, exact to the stroop.
- **Shield guardrails**: blocks payrolls over a 500 XLM demo cap, splits that
  don't sum to the budget, and treasuries without fee/reserve headroom.
- **Atomic payroll**: all agent payments in ONE Stellar transaction
  (multi-operation `payment`), job memo `APHQ:<slug>:<id>` on-chain.
- **Milestone escrow**: `createClaimableBalance` for the lead agent, then
  `claimClaimableBalance` signed by that agent's own wallet.
- **Verification**: paste any tx hash → Horizon lookup showing success, ledger,
  memo and decoded operations, plus a StellarExpert link.
- **Audit export**: JSON with public keys, plan and log — no secrets, ever.

### On-chain evidence (Stellar testnet, 2026-12-25)

Historical public transaction receipts are preserved in [`evidence.json`](./evidence.json). The included CLI independently verifies those receipts and can reproduce a fresh run with throwaway testnet wallets:

| Step | Transaction | Ledger |
|---|---|---|
| Atomic 6-agent payroll (120 XLM split) | `8a6ed2f98bef55d0de92ebe46b6de10a25f762f6c70ffc6930e5897b671b3f5e` | 6431757 |
| Create claimable-balance escrow (25 XLM) | `33b3a4cef26e9bca9bf50363ea9a3abcd330908a18364f087c919a393c12b68a` | 6431758 |
| Lead agent claims escrow | `1d7379a04da04488625bb0646e1c865c88574eea42b37594dbf50e42843b69c4` | 6431759 |

Verify any of them at
`https://stellar.expert/explorer/testnet/tx/<hash>` or
`https://horizon-testnet.stellar.org/transactions/<hash>`.

## How to run

No build step, no environment variables, no secrets.

```bash
# Option A — just serve the folder (browser demo; needs internet for the
# Stellar SDK CDN, Horizon and Friendbot):
python3 -m http.server 8000
# open http://localhost:8000  →  1) Create & fund wallets
#                               2) Route & split budget
#                               3) Pay payroll / escrow / claim

# Option B — offline unit tests for the planning logic:
node test.mjs

# Option C — reproduce the on-chain evidence from the CLI:
npm ci
node scripts/demo-tx.mjs --verify  # read-only historical receipt verification
node scripts/demo-tx.mjs --execute-testnet evidence-fresh.json # fresh TESTNET only; never overwrites evidence.json
```

## Honest limitations

- **Testnet only, by design.** Demo wallets hold worthless test XLM; secrets
  live in tab memory only (reload = new wallets). Do not send real funds.
- Routing is deterministic keyword scoring, not an LLM — the point of this
  entry is the payment/escrow/audit rail an LLM orchestrator would call.
- Escrow uses an unconditional claimant predicate for demo clarity; production
  would add time-based predicates (refund after deadline) or Soroban escrow.
- No mainnet, stablecoin or x402/MPP integration yet — the payroll core is
  asset-agnostic (`Asset.native()` today) and is the natural next step.

## Layout

- `index.html` — UI (single page, no framework)
- `app.js` — browser wallet/payroll/escrow/verify logic (Stellar SDK via CDN)
- `core.js` — pure routing, splitting, guardrails (shared with tests)
- `test.mjs` — offline unit tests · `scripts/demo-tx.mjs` — evidence generator
- `evidence.json` — testnet transaction hashes · MIT licensed
