// Reproduce on Stellar TESTNET only. No supplied wallet keys; secrets stay in memory.
import * as S from '@stellar/stellar-sdk';
import { readFile, writeFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { AGENTS, routeTask, splitBudget, validatePayroll, jobMemo } from '../core.js';

const HORIZON = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const server = new S.Horizon.Server(HORIZON);
const task = 'Research the market, build a landing page app, and report the budget';
const budget = 120;
const plan = splitBudget(routeTask(task), budget);
assert.deepEqual(validatePayroll(plan, budget, 10000), []);
const explorer = hash => 'https://stellar.expert/explorer/testnet/tx/' + hash;
const fetchJson = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${url}`);
  return r.json();
};
const txOps = hash => fetchJson(HORIZON + '/transactions/' + hash + '/operations?limit=100');
async function verify(e) {
  assert.equal(e.network, 'stellar-testnet');
  assert.equal(e.transactions.length, 3);
  for (const [i, t] of e.transactions.entries()) {
    assert.match(t.hash, /^[0-9a-f]{64}$/);
    const tx = await fetchJson(HORIZON + '/transactions/' + t.hash);
    assert.equal(tx.successful, true);
    assert.equal(tx.ledger, t.ledger);
    const ops = (await txOps(t.hash))._embedded.records;
    if (i === 0) {
      assert.equal(ops.length, e.agents.length);
      assert.equal(tx.source_account, e.treasury);
      for (const a of e.agents) {
        assert(ops.some(o => o.type === 'payment' && o.asset_type === 'native' && o.to === a.publicKey && o.amount === a.paidXlm));
      }
    } else if (i === 1) {
      assert.equal(ops.length, 1);
      assert.equal(ops[0].type, 'create_claimable_balance');
      assert.equal(ops[0].amount, '25.0000000');
      assert.equal(ops[0].asset, 'native');
      assert(ops[0].claimants.some(c => c.destination === e.agents[0].publicKey));
    } else {
      assert.equal(ops.length, 1);
      assert.equal(ops[0].type, 'claim_claimable_balance');
      assert.equal(ops[0].balance_id, e.transactions[1].balanceId);
      assert.equal(tx.source_account, e.agents[0].publicKey);
    }
    console.log('Verified', t.kind, t.hash, 'ledger', t.ledger);
  }
}
async function fund(k) {
  await fetchJson(FRIENDBOT + '?addr=' + encodeURIComponent(k.publicKey()));
  await server.loadAccount(k.publicKey());
}
async function submit(k, operations, memo) {
  const account = await server.loadAccount(k.publicKey());
  const builder = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET });
  for (const op of operations) builder.addOperation(op);
  const tx = builder.addMemo(S.Memo.text(memo)).setTimeout(120).build();
  tx.sign(k);
  const r = await server.submitTransaction(tx);
  assert.equal(r.successful, true);
  return { hash: r.hash, ledger: r.ledger, explorer: explorer(r.hash) };
}
const args = process.argv.slice(2);
if (args.length === 0 || args[0] === '--verify') {
  await verify(JSON.parse(await readFile(args[1] || new URL('../evidence.json', import.meta.url), 'utf8')));
} else if (args[0] === '--execute-testnet') {
  const out = args[1] || 'evidence-fresh.json';
  // Never overwrite original or existing evidence. Check before spending test XLM.
  try { await access(out); throw new Error('Output file already exists: ' + out); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const treasury = S.Keypair.random();
  const wallets = new Map(plan.map(a => [a.id, S.Keypair.random()]));
  for (const k of [treasury, ...wallets.values()]) await fund(k);
  const payroll = await submit(treasury, plan.map(a => S.Operation.payment({
    destination: wallets.get(a.id).publicKey(), asset: S.Asset.native(), amount: a.amount,
  })), jobMemo(task));
  const lead = wallets.get(plan[0].id);
  const hold = await submit(treasury, [S.Operation.createClaimableBalance({
    asset: S.Asset.native(), amount: '25.0000000',
    claimants: [new S.Claimant(lead.publicKey(), S.Claimant.predicateUnconditional())],
  })], jobMemo('escrow ' + task));
  const effects = await fetchJson(HORIZON + '/transactions/' + hold.hash + '/effects');
  const balanceId = effects._embedded.records.find(r => r.type === 'claimable_balance_created')?.balance_id;
  assert(balanceId, 'Claimable balance ID missing');
  const claim = await submit(lead, [S.Operation.claimClaimableBalance({ balanceId })], jobMemo('claim milestone'));
  const evidence = {
    network: 'stellar-testnet', horizon: HORIZON, generatedAt: new Date().toISOString(),
    note: 'Fresh testnet wallets; keys held only in memory and discarded.', task,
    treasury: treasury.publicKey(),
    agents: plan.map(a => ({ id: a.id, name: a.name, publicKey: wallets.get(a.id).publicKey(), paidXlm: a.amount })),
    transactions: [
      { kind: 'atomic-multi-op-payroll', ...payroll },
      { kind: 'create-claimable-balance-escrow', ...hold, balanceId },
      { kind: 'claim-claimable-balance', ...claim },
    ],
  };
  await verify(evidence);
  await writeFile(out, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log('Wrote public testnet receipts to', out);
} else {
  throw new Error('Usage: node scripts/demo-tx.mjs [--verify [file] | --execute-testnet [new-output-file]]');
}
