import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, readdirSync} from 'node:fs';
import ts from 'typescript';

const gameplay = new URL('../../src/gameplay/', import.meta.url);
const writers = new Set([
  'setItem', 'addItem', 'moveItem', 'transferItem', 'swapItems', 'clearAll', 'setEquipment',
  'listLot', 'listPack', 'listStock', 'delistLot', 'abandonStall', 'buyLot', 'claimRecoveryItem',
  'deposit', 'withdraw', 'withdrawDiamonds', 'addBuffer', 'returnBuffer', 'fulfill', 'collect',
  'claim', 'purchase', 'migrateLegacy', 'returnAll', 'acceptHunt', 'bindUnboundBankCards',
  'deliverBountyCompass', 'prepareTemplatePurchase', 'issueAdminReopenTool', 'recoverGrave',
]);
// Synchronous delivery adapters also run in native qualification or recovery.
// Their menu callers must enter via a deferred callback before invoking them.
const adapters = new Map([
  ['template_shop_ui.ts', 'prepareTemplatePurchase'],
  ['admin_ui.ts', 'issueAdminReopenTool'],
]);
const callbacks = new Map([['changeMenuInventory', 1], ['afterMenuInventoryChange', 2], ['tellerInventoryAction', 4]]);
function unguardedCalls(filename, source) {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const issues = [];
  function visit(node, guarded) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (adapters.get(filename) === node.name.text) return;
      // These are event-driven issuance/recovery entry points with independent journals.
      if (filename === 'financial_gameplay.ts' && ['deliverBountyCompass', 'distributeRampageCompasses',
        'ensureAcceptedHunt', 'installFinancialGameplay'].includes(node.name.text)) return;
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
      if (callbacks.has(name)) {
        // Only the deferred callback is guarded. Arguments evaluate immediately.
        node.arguments.forEach((arg, i) => visit(arg, guarded ||
          (i === callbacks.get(name) && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)))));
        return;
      }
      if (writers.has(name) && !guarded)
        issues.push(filename + ':' + (file.getLineAndCharacterOfPosition(node.getStart()).line + 1) + ' ' + name);
    }
    ts.forEachChild(node, child => visit(child, guarded));
  }
  visit(file, false);
  return issues;
}

test('item-moving menu calls run inside a deferred inventory callback', () => {
  const names = readdirSync(gameplay).filter(name => name.endsWith('_ui.ts') || name === 'financial_gameplay.ts');
  const issues = names.flatMap(name => unguardedCalls(name, readFileSync(new URL(name, gameplay), 'utf8')));
  const grave = new URL('../../../compatibility/vendor/grave/scripts/grave-recovery-menu.js', import.meta.url);
  issues.push(...unguardedCalls('grave-recovery-menu.js', readFileSync(grave, 'utf8')));
  assert.deepEqual(issues, []);
});
test('a direct slot write or a transfer in an eagerly evaluated argument fails the inventory check', () => {
  assert.equal(unguardedCalls('new_ui.ts', 'function act(){ bag.setItem(0, item); }').length, 1);
  assert.equal(unguardedCalls('new_ui.ts', 'changeMenuInventory(p, engine.buyLot(id));').length, 1);
  assert.deepEqual(unguardedCalls('new_ui.ts', 'changeMenuInventory(p, () => engine.buyLot(id));'), []);
  assert.deepEqual(unguardedCalls('grave.js',
    'afterMenuInventoryChange(p, next, () => recoverGrave(), "empty");'), []);
  assert.equal(unguardedCalls('grave.js',
    'afterMenuInventoryChange(p, next, recoverGrave(), () => recoverGrave());').length, 2);
});
