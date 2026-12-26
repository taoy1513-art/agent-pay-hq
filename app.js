// Agent Pay HQ — browser app. All signing happens locally; secrets stay in memory.
import { AGENTS, routeTask, splitBudget, validatePayroll, jobMemo, shortKey } from "./core.js";

const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const $ = (id) => document.getElementById(id);
const audit = [];
let treasury = null;          // { keypair, balance }
let wallets = new Map();      // agentId -> { keypair, balance }
let plan = [];
let busy = false;
let lastPaid = null;
let uncertain = false;
function signature() { return JSON.stringify([$("task").value, $("budget").value]); }
function lock(value) { busy = value; for (const id of ["task", "budget", "planBtn", "refreshBtn"]) $(id).disabled = value; if (value) for (const id of ["payBtn", "escrowBtn", "claimBtn"]) $(id).disabled = true; }
let escrow = null;            // { balanceId, agentId, amount }

function log(msg) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  audit.push({ at: new Date().toISOString(), msg });
  $("log").textContent = audit.map((a) => `[${a.at.slice(11, 19)}] ${a.msg}`).join("\n");
  $("log").scrollTop = $("log").scrollHeight;
}
const sdk = () => {
  if (!window.StellarSdk) throw new Error("Stellar SDK CDN did not load — check connection, then reload. Planning (step 2) still works offline.");
  return window.StellarSdk;
};
const server = () => new (sdk().Horizon.Server)(HORIZON);
const explorerTx = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function fund(publicKey) {
  const r = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(publicKey)}`);
  if (!r.ok && r.status !== 400) throw new Error(`Friendbot failed (${r.status}) for ${shortKey(publicKey)}`);
  // 400 usually means "already funded" — harmless on testnet.
}
async function balanceOf(publicKey) {
  const acct = await server().loadAccount(publicKey);
  const native = acct.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}
async function refreshBalances() {
  if (!treasury) return;
  treasury.balance = await balanceOf(treasury.keypair.publicKey());
  for (const w of wallets.values()) w.balance = await balanceOf(w.keypair.publicKey());
  renderWallets();
}
function renderWallets() {
  if (!treasury) return;
  const row = (label, w) => `<tr><td>${label}</td><td class="mono">${esc(w.keypair.publicKey())}</td><td>${Number(w.balance || 0).toFixed(2)} XLM</td></tr>`;
  $("wallets").innerHTML = `<table><tr><th>Wallet</th><th>Public key (testnet)</th><th>Balance</th></tr>
    ${row("🏦 Treasury", treasury)}
    ${AGENTS.map((a) => row(`${a.emoji} ${a.name} — ${a.role}`, wallets.get(a.id))).join("")}</table>`;
}

$("createBtn").onclick = async () => {
  try {
    $("createBtn").disabled = true;
    lock(true);
    const S = sdk();
    treasury = { keypair: S.Keypair.random(), balance: null };
    wallets = new Map(AGENTS.map((a) => [a.id, { keypair: S.Keypair.random(), balance: null }]));
    log(`Generated treasury ${shortKey(treasury.keypair.publicKey())} + ${AGENTS.length} agent wallets (secrets in memory only).`);
    for (const [label, w] of [["Treasury", treasury], ...AGENTS.map((a) => [a.name, wallets.get(a.id)])]) {
      await fund(w.keypair.publicKey());
      log(`Friendbot funded ${label}.`);
    }
    await refreshBalances();
    $("refreshBtn").disabled = false;
    log(`Treasury balance: ${treasury.balance} testnet XLM.`);
    lock(false);
    makePlan();
  } catch (e) { treasury = null; wallets.clear(); lock(false); $("refreshBtn").disabled = true; makePlan(); log(`ERROR: ${e.message}`); $("createBtn").disabled = false; }
};
$("refreshBtn").onclick = async () => { if (busy) return; lock(true); try { await refreshBalances(); log("Balances re-read from Horizon."); } catch (e) { log(`ERROR: ${e.message}`); } finally { lock(false); makePlan(); } };

function makePlan() {
  const task = $("task").value, budget = $("budget").value;
  plan = splitBudget(routeTask(task), budget);
  const problems = validatePayroll(plan, budget, treasury?.balance);
  $("plan").innerHTML = `<table><tr><th>Agent</th><th>Why</th><th>Share</th></tr>
    ${plan.map((a) => `<tr><td>${a.emoji} ${a.name}</td><td class="mut">${esc(a.role)} · score ${a.score}</td><td>${a.amount} XLM</td></tr>`).join("")}
    </table>` + (problems.length
      ? `<p class="bad">🛡️ Shield blocks this payroll: ${problems.map(esc).join(" ")}</p>`
      : `<p class="ok">🛡️ Shield: budget, split and treasury reserve check out.</p>`);
  $("payBtn").disabled = busy || uncertain || !(treasury && !problems.length && signature() !== lastPaid);
  $("escrowBtn").disabled = busy || uncertain || !(treasury && !problems.length && !escrow && Number(treasury.balance) >= 27);
  $("claimBtn").disabled = busy || uncertain || !escrow?.balanceId;
  log(`Routed "${task.slice(0, 60)}" → ${plan.map((a) => `${a.name} ${a.amount}`).join(", ")} XLM.`);
  return problems;
}
$("planBtn").onclick = makePlan;
$("task").addEventListener("input", makePlan);
$("budget").addEventListener("input", makePlan);

async function submit(builderOps, memo, signer) {
  const S = sdk();
  const account = await server().loadAccount(signer.publicKey());
  let tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET });
  for (const op of builderOps) tx = tx.addOperation(op);
  tx = tx.addMemo(S.Memo.text(memo)).setTimeout(120).build();
  tx.sign(signer);
  // Record the hash before broadcasting. On uncertain network failure do not resubmit.
  const hash = tx.hash().toString("hex");
  $("verifyHash").value = hash;
  log(`Signed testnet transaction ${hash}; verify this hash before retrying.`);
  uncertain = true;
  const result = await server().submitTransaction(tx);
  uncertain = false;
  return result;
}

$("payBtn").onclick = async () => {
  try {
    if (busy || uncertain || signature() === lastPaid || makePlan().length || !treasury) return;
    lock(true);
    await refreshBalances();
    if (makePlan().length) throw new Error("Shield blocked payroll after fresh balance check.");
    const S = sdk();
    const memo = jobMemo($("task").value);
    log(`Submitting atomic payroll (${plan.length} payment ops, memo "${memo}")…`);
    const res = await submit(plan.map((a) => S.Operation.payment({
      destination: wallets.get(a.id).keypair.publicKey(),
      asset: S.Asset.native(), amount: a.amount,
    })), memo, treasury.keypair);
    lastPaid = signature();
    $("payResult").innerHTML = `<p class="ok">✅ Payroll confirmed in ledger ${res.ledger}.</p>
      <p class="mono">tx: ${esc(res.hash)}<br>
      <a href="${explorerTx(res.hash)}" target="_blank" rel="noopener">StellarExpert (testnet)</a> ·
      <a href="${HORIZON}/transactions/${res.hash}" target="_blank" rel="noopener">Horizon record</a></p>`;
    $("verifyHash").value = res.hash;
    log(`Payroll tx ${res.hash} confirmed (ledger ${res.ledger}).`);
    await refreshBalances();
  } catch (e) {
    const detail = e?.response?.data?.extras?.result_codes ? JSON.stringify(e.response.data.extras.result_codes) : e.message;
    log(`ERROR: payroll failed — ${detail}${uncertain ? " — result uncertain; verify signed transaction before any retry." : ""}`);
  } finally { lock(false); makePlan(); }
};

$("escrowBtn").onclick = async () => {
  try {
    if (busy || uncertain || escrow || makePlan().length || !treasury) return;
    lock(true);
    await refreshBalances();
    if (makePlan().length || Number(treasury.balance) < 27) throw new Error("Shield blocked milestone: reserve too low.");
    const S = sdk();
    const lead = plan[0];
    const amount = "25.0000000";
    const res = await submit([S.Operation.createClaimableBalance({
      asset: S.Asset.native(), amount,
      claimants: [new S.Claimant(wallets.get(lead.id).keypair.publicKey(), S.Claimant.predicateUnconditional())],
    })], jobMemo("escrow " + $("task").value), treasury.keypair);
    escrow = { balanceId: null, agentId: lead.id, amount };
    const fx = await (await fetch(`${HORIZON}/transactions/${res.hash}/effects`)).json();
    const balanceId = fx._embedded.records.find((r) => r.type === "claimable_balance_created")?.balance_id;
    if (!balanceId) throw new Error("Escrow created but balance_id not found in Horizon effects. Verify the transaction hash; do not recreate.");
    escrow = { balanceId, agentId: lead.id, amount };
    $("claimBtn").disabled = false;
    $("payResult").innerHTML = `<p class="ok">🔒 Escrowed 25 XLM for ${esc(lead.name)} as a claimable balance.</p>
      <p class="mono">balance_id: ${esc(balanceId)}<br>tx: <a href="${explorerTx(res.hash)}" target="_blank" rel="noopener">${esc(res.hash)}</a></p>`;
    log(`Escrow tx ${res.hash}; balance_id ${balanceId.slice(0, 16)}… for ${lead.name}.`);
    await refreshBalances();
  } catch (e) { log(`ERROR: escrow failed — ${e.message}`); } finally { lock(false); makePlan(); }
};

$("claimBtn").onclick = async () => {
  try {
    if (busy || uncertain || !escrow?.balanceId) return;
    lock(true);
    const S = sdk();
    const leadWallet = wallets.get(escrow.agentId);
    const res = await submit([S.Operation.claimClaimableBalance({ balanceId: escrow.balanceId })],
      jobMemo("claim milestone"), leadWallet.keypair);
    $("payResult").innerHTML = `<p class="ok">🎉 ${esc(AGENTS.find((a) => a.id === escrow.agentId).name)} claimed the 25 XLM milestone.</p>
      <p class="mono">tx: <a href="${explorerTx(res.hash)}" target="_blank" rel="noopener">${esc(res.hash)}</a></p>`;
    log(`Claim tx ${res.hash} confirmed.`);
    escrow = null;
    await refreshBalances();
  } catch (e) { log(`ERROR: claim failed — ${e.message}`); } finally { lock(false); makePlan(); }
};

$("verifyBtn").onclick = async () => {
  const hash = $("verifyHash").value.trim();
  if (!/^[0-9a-f]{64}$/i.test(hash)) { $("verifyResult").innerHTML = `<p class="bad">Enter a 64-character hex transaction hash.</p>`; return; }
  try {
    const tx = await (await fetch(`${HORIZON}/transactions/${hash}`)).json();
    if (tx.status === 404 || !tx.hash) throw new Error("Not found on testnet Horizon.");
    const ops = await (await fetch(`${HORIZON}/transactions/${hash}/operations?limit=100`)).json();
    const lines = ops._embedded.records.map((o) =>
      o.type === "payment" ? `payment ${o.amount} XLM → ${shortKey(o.to)}`
      : o.type === "create_claimable_balance" ? `escrow ${o.amount} XLM (balance ${String(o.balance_id).slice(0, 12)}…)`
      : o.type === "claim_claimable_balance" ? `claim balance ${String(o.balance_id).slice(0, 12)}…`
      : o.type);
    $("verifyResult").innerHTML = `<p class="${tx.successful ? "ok" : "bad"}">${tx.successful ? "✅ Successful" : "❌ Failed"}
      · ledger ${tx.ledger} · ${esc(tx.created_at)} · memo: ${esc(tx.memo || "—")}</p>
      <p class="mono">${lines.map(esc).join("<br>")}<br>
      <a href="${explorerTx(hash)}" target="_blank" rel="noopener">Open in StellarExpert</a></p>`;
    log(`Verified tx ${hash.slice(0, 12)}… (${lines.length} ops, successful=${tx.successful}).`);
  } catch (e) { $("verifyResult").innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
};

$("exportBtn").onclick = () => {
  const data = {
    exportedAt: new Date().toISOString(), network: "stellar-testnet",
    treasury: treasury?.keypair.publicKey() || null,
    agents: AGENTS.map((a) => ({ id: a.id, name: a.name, publicKey: wallets.get(a.id)?.keypair.publicKey() || null })),
    plan: plan.map((a) => ({ agent: a.id, amountXlm: a.amount })),
    audit,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = "agent-pay-hq-audit.json"; a.click();
  URL.revokeObjectURL(url);
  log("Audit log exported (public keys only, no secrets).");
};

makePlan();
if (!window.StellarSdk) log("Note: Stellar SDK CDN not loaded yet/offline — routing & budget split still work; wallet steps need network.");
