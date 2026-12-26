// DOM shim tests browser app controls without real wallet writes or browser networking.
import assert from 'node:assert/strict';
const nodes = new Map();
globalThis.document={getElementById(id) {
  if(!nodes.has(id)) nodes.set(id,{value:'',textContent:'',innerHTML:'',disabled:true,addEventListener(event,handler){this[event]=handler}});
  return nodes.get(id);
}};
const $=id=>document.getElementById(id);
$('task').value='Research the market, build a landing page app, and report the budget';
$('budget').value='120';
globalThis.window={};
await import('./app.js');
assert.match($('plan').innerHTML,/Shield: budget, split/);
assert.equal($('payBtn').disabled,true); // no treasury
$('budget').value='501';
$('budget').input();
assert.match($('plan').innerHTML,/guardrail/);
assert.equal($('payBtn').disabled,true);
assert.equal($('escrowBtn').disabled,true);
$('budget').value='120';
$('budget').input();
assert.match($('plan').innerHTML,/Shield: budget, split/);
assert.match($('plan').innerHTML,/25\.2631578 XLM/);
$('budget').value='0.00100001';
$('budget').input();
assert.match($('plan').innerHTML,/Shield blocks/);
console.log('UI shim: default, over-cap input, restore, invalid precision and no wallets passed');
