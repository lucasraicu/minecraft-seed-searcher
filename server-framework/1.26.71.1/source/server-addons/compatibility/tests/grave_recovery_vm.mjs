import fs from 'node:fs';
import vm from 'node:vm';

// Execute the actual recovery modules in legacy full-Grave VM tests. Only native
// forms are mocked; custody and ownership run through the production modules.
export function installGraveRecovery(context) {
  // These VM harnesses await an entire interaction in one queued event. Let the
  // menu schedule its next tick without blocking their event-queue drain.
  context.system.runTimeout ??= callback => queueMicrotask(callback);
  const read=name=>fs.readFileSync(new URL(`../vendor/grave/scripts/${name}`,import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const forms=`class Form{title(){return this;}body(){return this;}button(){return this;}button1(){return this;}button2(){return this;}async show(){return {selection:0,canceled:false};}}
    class ActionFormData extends Form{} class MessageFormData extends Form{}`;
  vm.runInContext(`globalThis.ArenaRespawns=(()=>{${read('arena-respawn.js')}\nreturn ArenaRespawns;})();`,context);
  vm.runInContext(`globalThis.CombatLogGraves=(()=>{${read('combat-log-recovery.js')}\nreturn CombatLogGraves;})();`,context);
  vm.runInContext(`globalThis.createCombatLogPort=(()=>{${read('combat-log-port.js')}\nreturn createCombatLogPort;})();`,context);
  vm.runInContext(`globalThis.openGraveRecovery=(()=>{${forms}\n
    const recovery=(()=>{${read('grave-recovery.js')}\nreturn {observeGrave,recoverGrave,discardGraveContents};})();
    const {observeGrave,recoverGrave,discardGraveContents}=recovery;
    const FormCancelationReason={UserBusy:'UserBusy',UserClosed:'UserClosed'};
    ${read('menu-style.js')}
    ${read('menu-inventory.js')}
    ${read('grave-recovery-menu.js')}\nreturn openGraveRecovery;})();`,context);
}
