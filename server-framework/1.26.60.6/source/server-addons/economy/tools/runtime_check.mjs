import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const generatedDir = path.resolve(rootDir, 'tests/runtime/.generated');

function runCmd(bin, args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd, stdio: 'inherit' });
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error(`Command timed out after 120s: ${bin} ${args.join(' ')}`));
    }, 120000);
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code}): ${bin} ${args.join(' ')}`));
    });
  });
}

export async function generateFixturesAndBuild() {
  fs.mkdirSync(generatedDir, { recursive: true });
  const mockPath = path.resolve(generatedDir, 'mock_minecraft.mjs');
  const mockBankPath = path.resolve(generatedDir, 'mock_bank.mjs');
  fs.writeFileSync(mockBankPath, 'export class BankRuntime {}\n');

  const mockCode = `
export const EquipmentSlot = Object.freeze({Head:'Head',Chest:'Chest',Legs:'Legs',Feet:'Feet',Mainhand:'Mainhand',Offhand:'Offhand'});
const worldProps = new Map();
const players = [];
const dims = new Map();

export const ItemLockMode = Object.freeze({inventory:'inventory',none:'none',slot:'slot'});
export class BlockPermutation {
  constructor(typeId, states={}) { this.type={id:typeId}; this.states={...states}; }
  static resolve(typeId, states={}) { return new BlockPermutation(typeId, states); }
  getState(name) { return this.states[name]; }
}

export class ItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this.maxAmount = ['minecraft:wooden_shovel','minecraft:enchanted_book','minecraft:diamond_sword','minecraft:shield','minecraft:potion','economy:bounty_compass','economy:bank_card','economy:hunting_cache'].includes(typeId) ? 1 : 64;
    this.nameTag = undefined;
    this._lore = [];
    this._dp = new Map();
    this._damage = 0;
    this._enchants = [];
    this._comps = new Map();
    this.__payload = undefined;
    this.lockMode = 'none';
    this.keepOnDeath = false;
  }
  getLore() { return [...this._lore]; }
  getCanDestroy() { return []; }
  getCanPlaceOn() { return []; }
  getTags() { return []; }
  setLore(l) { this._lore = l ? [...l] : []; }
  getDynamicProperty(k) { return this._dp.get(k); }
  setDynamicProperty(k, v) { if (this.maxAmount !== 1) throw new Error('Cannot set dynamic properties on stackable items'); if (v === undefined) this._dp.delete(k); else this._dp.set(k, v); }
  getDynamicPropertyIds() { return [...this._dp.keys()]; }
  getComponent(id) {
    id = id.replace(/^minecraft:/, '');
    if (id === 'durability') { const item=this; return { get damage() { return item._damage; }, set damage(value) { item._damage=value; } }; }
    if (id === 'enchantable') return { getEnchantments: () => [...this._enchants] };
    return this._comps.get(id);
  }
  clone() {
    const c = new ItemStack(this.typeId, this.amount);
    c.maxAmount = this.maxAmount;
    c.nameTag = this.nameTag;
    c._lore = [...this._lore];
    c._dp = new Map(this._dp);
    c._damage = this._damage;
    c._enchants = this._enchants.map(e => ({ ...e }));
    c.lockMode = this.lockMode;
    c.keepOnDeath = this.keepOnDeath;
    for (const [k, v] of this._comps.entries()) c._comps.set(k, JSON.parse(JSON.stringify(v)));
    if (this.__payload !== undefined) {
      c.__payload = typeof this.__payload === 'object' && this.__payload !== null
        ? JSON.parse(JSON.stringify(this.__payload)) : this.__payload;
    }
    return c;
  }
  isStackableWith(o) {
    if (!o || this.maxAmount === 1 || o.maxAmount === 1 || this.typeId !== o.typeId || this.nameTag !== o.nameTag) return false;
    if (this._lore.length !== o._lore.length || this._damage !== o._damage) return false;
    for (let i = 0; i < this._lore.length; i++) if (this._lore[i] !== o._lore[i]) return false;
    if (this._dp.size !== o._dp.size) return false;
    for (const [k, v] of this._dp.entries()) if (o._dp.get(k) !== v) return false;
    if (JSON.stringify(this.__payload) !== JSON.stringify(o.__payload)) return false;
    return true;
  }
}

// Native-shaped ordinary potion fixtures; tests still do not qualify BDS delivery.
export const Potions = {
  getEffectType(id) { return id==='minecraft:regeneration' ? {id,durationTicks:900} : ['minecraft:swiftness','minecraft:fire_resistance'].includes(id) ? {id,durationTicks:3600} : undefined; },
  resolve(id,delivery) {
    const effect=typeof id==='string'?this.getEffectType(id):id;
    if(!effect||delivery!=='Consume')throw Error('Unsupported test potion');
    const item=new ItemStack('minecraft:potion',1);
    item._comps.set('potion',{potionEffectType:{...effect},potionDeliveryType:{id:delivery}});return item;
  }
};

export class Container {
  get emptySlotsCount() { return this.slots.filter(item => item === undefined).length; }
  constructor(size) {
    this.size = size;
    this.slots = new Array(size).fill(undefined);
    this.throwOnSet = new Map();
    this.throwOnAdd = false;
  }
  getItem(s) {
    if (s < 0 || s >= this.size) return undefined;
    const it = this.slots[s];
    return it ? it.clone() : undefined;
  }
  setItem(s, it) {
    if (s < 0 || s >= this.size) throw new Error('Slot out of bounds');
    if (this.throwOnSet.has(s)) throw new Error(this.throwOnSet.get(s));
    this.slots[s] = it ? it.clone() : undefined;
  }
  transferItem(fromSlot,target) {
    const item=this.getItem(fromSlot);if(!item)throw new Error('Native source is empty');
    const remainder=target.addItem(item);this.slots[fromSlot]=remainder?.clone();return remainder;
  }
  addItem(it) {
    if (this.throwOnAdd) throw new Error('Container addItem write fault');
    if (!it || it.amount <= 0) return undefined;
    let rem = it.amount;
    const max = it.maxAmount || 64;
    for (let i = 0; i < this.size && rem > 0; i++) {
      const cur = this.slots[i];
      if (cur && cur.isStackableWith(it) && cur.amount < max) {
        const add = Math.min(rem, max - cur.amount);
        cur.amount += add;
        rem -= add;
      }
    }
    for (let i = 0; i < this.size && rem > 0; i++) {
      if (!this.slots[i]) {
        const add = Math.min(rem, max);
        const placed = it.clone();
        placed.amount = add;
        this.slots[i] = placed;
        rem -= add;
      }
    }
    if (rem === 0) return undefined;
    const remIt = it.clone();
    remIt.amount = rem;
    return remIt;
  }
}

export class Player {
  constructor(id) {
    this.id = id;
    this._dp = new Map();
    this.container = new Container(36);
  }
  getDynamicProperty(k) { return this._dp.get(k); }
  setDynamicProperty(k, v) { if (v === undefined) this._dp.delete(k); else this._dp.set(k, v); }
  getComponent(id) {
    id=id.replace(/^minecraft:/, '');
    if (id === 'inventory') return { container: this.container };
    return undefined;
  }
}

export class Block {
  constructor(typeId = 'minecraft:barrel', size = 27) {
    this.typeId = typeId;
    this.container = new Container(size);
  }
  getComponent(id) {
    id=id.replace(/^minecraft:/, '');
    if (id === 'inventory') return { container: this.container };
    return undefined;
  }
}

export class Dimension {
  constructor(id) {
    this.id = id;
    this.blocks = new Map();
  }
  getBlock(c) {
    return this.blocks.get(c.x + ',' + c.y + ',' + c.z);
  }
}

export const world = {
  getDynamicPropertyIds() { return [...worldProps.keys()]; },
  getDynamicProperty(k) { return worldProps.get(k); },
  setDynamicProperty(k, v) { if (v === undefined) worldProps.delete(k); else worldProps.set(k, v); },
  getAllPlayers() { return [...players]; },
  getDimension(id) {
    if (!dims.has(id)) dims.set(id, new Dimension(id));
    return dims.get(id);
  }
};

export const ScriptEventSource = {Server:'Server',Entity:'Entity',Block:'Block'};
const scriptListeners=[];
export const system = { currentTick: 0,
  sentScriptEvents:[],
  afterEvents:{scriptEventReceive:{subscribe(callback){scriptListeners.push(callback);},unsubscribe(callback){const index=scriptListeners.indexOf(callback);if(index>=0)scriptListeners.splice(index,1);}}},
  sendScriptEvent(id,message){system.sentScriptEvents.push({id,message});},
  runTimeout(callback,ticks=1) { Promise.resolve().then(()=>{system.currentTick+=ticks;callback();});return system.currentTick+ticks; }
};

export const mockControl = {
  reset() {
    worldProps.clear();
    players.length = 0;
    dims.clear();
    dims.set('overworld', new Dimension('overworld'));
    system.currentTick = 0;
    system.sentScriptEvents.length=0;
  },
  addPlayer(p) { players.push(p); return p; },
  scriptEvent(event){for(const callback of [...scriptListeners])callback(event);},
  setBlock(dimId, coords, b) {
    const dim = world.getDimension(dimId);
    const key = coords.x + ',' + coords.y + ',' + coords.z;
    if (b === undefined) dim.blocks.delete(key);
    else dim.blocks.set(key, b);
  }
};
`;
  fs.writeFileSync(mockPath, mockCode);

  const esbuild = require('esbuild');
  await esbuild.build({
    entryPoints: {
      inventory: path.resolve(rootDir, 'src/runtime/inventory.ts'),
      escrow: path.resolve(rootDir, 'src/runtime/escrow.ts'),
      storage: path.resolve(rootDir, 'src/runtime/storage.ts'),
      combat_runtime: path.resolve(rootDir, 'src/runtime/combat_runtime.ts'),
      tracker_compass: path.resolve(rootDir, 'src/runtime/tracker_compass.ts')
    },
    outdir: generatedDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
    external: [mockPath],
    alias: {
      '@minecraft/server': mockPath
    }
  });

  // Compile TypeScript runtime test suites (combat_runtime_test, tracker_compass_test)
  const testsDir = path.resolve(rootDir, 'tests/runtime');
  const generatedTestsDir = path.resolve(generatedDir, 'tests');
  fs.rmSync(generatedTestsDir, { recursive: true, force: true });
  fs.mkdirSync(generatedTestsDir, { recursive: true });

  const tsTestFiles = fs.readdirSync(testsDir).filter(n => n.endsWith('_test.ts') && n !== 'bank_access_policy_test.ts');
  if (tsTestFiles.length > 0) {
    const entryPoints = {};
    for (const f of tsTestFiles) {
      entryPoints[f.replace(/\.ts$/, '')] = path.resolve(testsDir, f);
    }
    await esbuild.build({
      entryPoints,
      outdir: generatedTestsDir,
      bundle: true,
      platform: 'node',
      format: 'esm',
      outExtension: { '.js': '.mjs' },
      external: [mockPath],
      alias: {
        '@minecraft/server': mockPath
      }
    });
  }
}

export async function main() {
  const tscBin = require.resolve('typescript/bin/tsc');
  const addonTsconfig = path.resolve(rootDir, 'tsconfig.json');
  if (fs.existsSync(addonTsconfig)) {
    console.log('[runtime_check] Running TypeScript strict typecheck...');
    await runCmd(process.execPath, [tscBin, '--project', addonTsconfig, '--noEmit'], rootDir);
  }
  console.log('[runtime_check] Generating runtime fixtures and building bundles...');
  await generateFixturesAndBuild();

  const testFiles = [];
  const oldTest = path.resolve(rootDir, 'tests/runtime/runtime.test.mjs');
  if (fs.existsSync(oldTest)) testFiles.push(oldTest);

  const generatedTestsDir = path.resolve(generatedDir, 'tests');
  if (fs.existsSync(generatedTestsDir)) {
    const genFiles = fs.readdirSync(generatedTestsDir).filter(n => n.endsWith('.mjs')).map(n => path.resolve(generatedTestsDir, n));
    testFiles.push(...genFiles);
  }

  if (testFiles.length === 0) {
    throw new Error('No runtime test files found.');
  }

  console.log(`[runtime_check] Discovered ${testFiles.length} runtime test suites:`);
  for (const tf of testFiles) console.log(`  - ${path.relative(rootDir, tf)}`);

  for (const tf of testFiles) {
    console.log(`[runtime_check] Executing runtime test suite: ${path.relative(rootDir, tf)}`);
    await runCmd(process.execPath, ['--test', tf], rootDir);
  }
  console.log(`[runtime_check] All ${testFiles.length} runtime test suites completed successfully.`);
}

function isMainScript() {
  if (!process.argv[1]) return false;
  try {
    const scriptPath = fs.realpathSync(__filename);
    const invokedPath = fs.realpathSync(process.argv[1]);
    return scriptPath === invokedPath;
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isMainScript()) {
  console.log('[runtime_check] Starting runtime checks and test execution...');
  main().catch(err => {
    console.error('[runtime_check] Execution error:', err);
    process.exit(1);
  });
}
