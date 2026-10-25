var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// reviews/addon-system-audit-2026-10-24/reproduce.ts
var import_strict = __toESM(require("node:assert/strict"));
var import_node_test = require("node:test");

// server-addons/economy/tests/gameplay/mock_minecraft.ts
var ItemStack = class {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
  }
};
var ActionFormData = class {
  titleText;
  bodyText;
  buttons = [];
  title(t) {
    this.titleText = t;
    return this;
  }
  body(b) {
    this.bodyText = b;
    return this;
  }
  button(text, icon) {
    this.buttons.push({ text, icon });
    return this;
  }
  show(player) {
    return Promise.resolve({ canceled: true });
  }
};
var MessageFormData = class {
  titleText;
  bodyText;
  btn1;
  btn2;
  title(t) {
    this.titleText = t;
    return this;
  }
  body(b) {
    this.bodyText = b;
    return this;
  }
  button1(b) {
    this.btn1 = b;
    return this;
  }
  button2(b) {
    this.btn2 = b;
    return this;
  }
  show(player) {
    return Promise.resolve({ selection: 1 });
  }
};
var ModalFormData = class {
  titleText;
  controls = [];
  title(t) {
    this.titleText = t;
    return this;
  }
  textField(label, placeholder, options) {
    this.controls.push({ type: "textField", label, placeholder, options });
    return this;
  }
  slider(label, min, max, options) {
    this.controls.push({ type: "slider", label, min, max, options });
    return this;
  }
  toggle(label, options) {
    this.controls.push({ type: "toggle", label, options });
    return this;
  }
  dropdown(label, items, options) {
    this.controls.push({ type: "dropdown", label, items, options });
    return this;
  }
  submitButton(t) {
    return this;
  }
  show(player) {
    return Promise.resolve({ canceled: true });
  }
};
var EventSignal = class {
  listeners = [];
  subscribe(fn) {
    this.listeners.push(fn);
    return fn;
  }
  unsubscribe(fn) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
};
var world = {
  beforeEvents: {
    playerInteractWithBlock: new EventSignal(),
    playerInteractWithEntity: new EventSignal(),
    itemUse: new EventSignal(),
    chatSend: new EventSignal()
  },
  afterEvents: {
    playerSpawn: new EventSignal()
  },
  sendMessage: (msg) => {
  },
  getAllPlayers: () => []
};
var system = {
  beforeEvents: {
    startup: new EventSignal()
  },
  afterEvents: {
    scriptEventReceive: new EventSignal()
  },
  run: (fn) => {
    fn();
  },
  runInterval: (fn, ticks) => 0,
  runTimeout: (fn, ticks) => 0,
  sendScriptEvent: (id, message) => {
  }
};

// server-addons/economy/src/gameplay/validation.ts
var SessionManager = class {
  static activeSessions = /* @__PURE__ */ new Map();
  static SESSION_TIMEOUT_MS = 6e4;
  /**
   * Attempts to acquire a form session for a player.
   * If a prior session timed out (>60s), it is automatically superseded.
   */
  static acquire(player, formType) {
    const existing = this.activeSessions.get(player.id);
    const now = Date.now();
    if (existing) {
      if (now - existing.startedAt > this.SESSION_TIMEOUT_MS) {
        this.activeSessions.delete(player.id);
      } else {
        return false;
      }
    }
    this.activeSessions.set(player.id, {
      playerId: player.id,
      formType,
      startedAt: now
    });
    return true;
  }
  /**
   * Releases an active session. Must be called in finally block after form completion/cancellation.
   */
  static release(playerOrId) {
    const id = typeof playerOrId === "string" ? playerOrId : playerOrId.id;
    this.activeSessions.delete(id);
  }
  /**
   * Checks whether a player currently has an active session.
   */
  static isBusy(player) {
    const existing = this.activeSessions.get(player.id);
    if (!existing) return false;
    if (Date.now() - existing.startedAt > this.SESSION_TIMEOUT_MS) {
      this.activeSessions.delete(player.id);
      return false;
    }
    return true;
  }
};

// server-addons/economy/src/gameplay/leaderboard_ui.ts
var cachedLeaderboard;
var CACHE_TTL_MS = 15e3;
function getRankedLeaderboard(platform) {
  const ledger = platform.engine.getLedger();
  const now = Date.now();
  if (cachedLeaderboard && cachedLeaderboard.generation === ledger.generation && now - cachedLeaderboard.timestamp < CACHE_TTL_MS) {
    return cachedLeaderboard;
  }
  let totalCoins = 0;
  const accountsList = Array.from(ledger.accounts.values());
  for (const acc of accountsList) {
    totalCoins += acc.coins;
  }
  const sorted = [...accountsList].sort((a, b) => {
    if (b.coins !== a.coins) return b.coins - a.coins;
    return a.accountId.localeCompare(b.accountId);
  });
  let activeLotsCount = 0;
  for (const lot of ledger.lots.values()) {
    if (lot.status === "ACTIVE") activeLotsCount++;
  }
  const rankedEntries = [];
  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const acc = sorted[i];
    if (i > 0 && acc.coins < sorted[i - 1].coins) {
      currentRank = i + 1;
    }
    const diamonds = acc.coins / 10;
    const pct = totalCoins > 0 ? (acc.coins / totalCoins * 100).toFixed(1) + "%" : "0.0%";
    rankedEntries.push({
      rank: currentRank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: acc.coins,
      diamonds,
      percentOfSupply: pct
    });
  }
  cachedLeaderboard = {
    generation: ledger.generation,
    timestamp: now,
    totalCoins,
    totalDiamonds: totalCoins / 10,
    activeLotsCount,
    entries: rankedEntries
  };
  return cachedLeaderboard;
}
async function openTerminalLeaderboard(player, platform, page = 0) {
  if (!player.isValid) return;
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "leaderboard")) {
    player.sendMessage("\xA7e[Wealth Registry] You already have an open menu.");
    return;
  }
  try {
    const data = getRankedLeaderboard(platform);
    const myAccountId = platform.account(player);
    const myEntry = data.entries.find((e) => e.accountId === myAccountId);
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
    const currentPage = Math.max(0, Math.min(page, totalPages - 1));
    const pageEntries = data.entries.slice(
      currentPage * pageSize,
      (currentPage + 1) * pageSize
    );
    let personalStatus = "";
    if (myEntry) {
      personalStatus = `\xA77Your Wealth: \xA7eRank #${myEntry.rank} \xA77\u2014 \xA76${myEntry.coins.toLocaleString()} coins \xA77(\xA7b${myEntry.diamonds.toLocaleString()} diamonds\xA77, \xA7a${myEntry.percentOfSupply}\xA77)

`;
    } else {
      personalStatus = "\xA77Your Wealth: \xA78(No registered account)\n\n";
    }
    let bodyText = `\xA7eCentral Bank Wealth Registry
\xA77Circulating Coins: \xA76${data.totalCoins.toLocaleString()} \xA77(\xA7b${data.totalDiamonds.toLocaleString()} reserve diamonds\xA77)
\xA77Active Market Lots: \xA7f${data.activeLotsCount}
\xA77Page: \xA7f${currentPage + 1} / ${totalPages}

` + personalStatus + `\xA7fServer Accounts:`;
    const form = new ActionFormData().title("\xA76SMP Wealth Registry").body(bodyText);
    for (const e of pageEntries) {
      form.button(
        `#${e.rank} \xA7f${e.displayName}
\xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77, \xA7a${e.percentOfSupply}\xA77)`,
        "textures/items/gold_ingot"
      );
    }
    if (currentPage > 0) {
      form.button("\xA7b\xAB Previous Page", "textures/ui/left_arrow");
    }
    if (currentPage < totalPages - 1) {
      form.button("\xA7bNext Page \xBB", "textures/ui/right_arrow");
    }
    form.button("\xA7cClose", "textures/ui/cancel");
    const res = await form.show(player);
    if (res.canceled || res.selection === void 0) return;
    let buttonIndex = pageEntries.length;
    let prevIndex = -1;
    let nextIndex = -1;
    if (currentPage > 0) {
      prevIndex = buttonIndex++;
    }
    if (currentPage < totalPages - 1) {
      nextIndex = buttonIndex++;
    }
    if (res.selection === prevIndex) {
      SessionManager.release(player);
      await openTerminalLeaderboard(player, platform, currentPage - 1);
    } else if (res.selection === nextIndex) {
      SessionManager.release(player);
      await openTerminalLeaderboard(player, platform, currentPage + 1);
    }
  } finally {
    SessionManager.release(sessionPlayerId);
  }
}

// server-addons/economy/src/gameplay/teller_ui.ts
var cardIssueCooldowns = /* @__PURE__ */ new Map();
var CARD_COOLDOWN_MS = 6e4;
async function openTellerMenu(player, platform) {
  if (!player.isValid) return;
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "teller")) {
    player.sendMessage("\xA7e[Central Bank] You already have an active menu open.");
    return;
  }
  try {
    const accountId = platform.account(player);
    const balRes = platform.engine.getBalance(accountId);
    const coins = balRes.ok ? balRes.value.coins : 0;
    const diamonds = coins / 10;
    const isMaintenance = platform.bank.isMaintenance();
    const canMutate = platform.bank.canMutate(player);
    let statusHeader = `\xA77Account Balance: \xA76${coins.toLocaleString()} coins \xA77(\xA7b${diamonds.toLocaleString()} diamonds\xA77)`;
    if (isMaintenance) {
      statusHeader += "\n\xA7c\u26A0 Bank is currently undergoing scheduled maintenance. Financial transactions are paused.";
    } else if (!canMutate) {
      statusHeader += "\n\xA7e\u26A0 Bank teller services are currently restricted (verify proximity and gateway readiness).";
    }
    const form = new ActionFormData().title("\xA76Central Bank Teller").body(`\xA7eWelcome to the Central Bank of the SMP, \xA7f${player.name}\xA7e!

${statusHeader}

\xA77Exchange rate: \xA7f1 diamond = 10 coins\xA77. Choose an option:`).button("\xA7aDeposit Diamonds\n\xA78Exchange diamonds for coins", "textures/items/diamond").button("\xA7bWithdraw Diamonds\n\xA78Redeem coins for diamonds", "textures/items/diamond").button("\xA7eWealth Registry\n\xA78View server rankings", "textures/items/book_written").button("\xA76Issue Bank Card\n\xA78Portable balance & shop tracker", "textures/items/paper").button("\xA7dRecover Items\n\xA78Retrieve quarantined goods", "textures/items/chest");
    const res = await form.show(player);
    if (res.canceled || res.selection === void 0) return;
    switch (res.selection) {
      case 0:
        await handleDepositFlow(player, platform, accountId);
        break;
      case 1:
        await handleWithdrawFlow(player, platform, accountId);
        break;
      case 2:
        SessionManager.release(player);
        await openTerminalLeaderboard(player, platform, 0);
        break;
      case 3:
        await handleCardIssueFlow(player, platform);
        break;
      case 4:
        await handleRecoveryFlow(player, platform, accountId);
        break;
    }
  } finally {
    SessionManager.release(sessionPlayerId);
  }
}
async function handleDepositFlow(player, platform, accountId) {
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    await showMessage(
      player,
      "\xA7cTransaction Unavailable",
      "The Central Bank cannot process deposits right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return;
  }
  const diamondCount = platform.inventory.countDiamonds(accountId);
  if (diamondCount <= 0) {
    const backRes = await showMessage(
      player,
      "\xA7cNo Diamonds Available",
      "You do not have any ordinary diamonds in your inventory to deposit.\n\n\xA77Rate: 1 diamond = 10 coins.",
      "Back to Teller"
    );
    if (backRes === 0) {
      SessionManager.release(player);
      await openTellerMenu(player, platform);
    }
    return;
  }
  const modal = new ModalFormData().title("\xA76Deposit Diamonds").slider(
    `Select diamonds to deposit (Available: ${diamondCount}):`,
    1,
    diamondCount,
    { defaultValue: 1 }
  ).submitButton("Review Deposit");
  const modalRes = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return;
  const rawQty = modalRes.formValues[0];
  const depositQuantity = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (depositQuantity < 1 || depositQuantity > diamondCount) {
    player.sendMessage("\xA7cInvalid deposit quantity.");
    return;
  }
  const coinsCredited = depositQuantity * 10;
  const confirmForm = new MessageFormData().title("\xA76Confirm Diamond Deposit").body(
    `\xA7eDeposit Summary:

\xA77Diamonds to Deposit: \xA7b${depositQuantity} diamonds
\xA77Coins to Credit: \xA76+${coinsCredited} coins
\xA77Exchange Rate: \xA7f1 diamond = 10 coins

\xA7fDo you confirm this exchange?`
  ).button1("\xA7aConfirm Deposit").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) {
    player.sendMessage("\xA77Deposit cancelled.");
    return;
  }
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cDeposit failed: bank availability changed.");
    return;
  }
  const freshDiamonds = platform.inventory.countDiamonds(accountId);
  if (freshDiamonds < depositQuantity) {
    player.sendMessage("\xA7cDeposit failed: diamond count in inventory changed.");
    return;
  }
  const result = platform.engine.deposit(accountId, depositQuantity);
  if (!result.ok) {
    player.sendMessage(`\xA7cDeposit failed: ${result.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  await showMessage(
    player,
    "\xA7aDeposit Successful",
    `\xA77Credited: \xA76+${result.value.coinsCredited} coins
\xA77New Balance: \xA76${result.value.newBalanceCoins} coins
\xA78Operation ID: ${result.value.opId}`,
    "Close"
  );
}
async function handleWithdrawFlow(player, platform, accountId) {
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    await showMessage(
      player,
      "\xA7cTransaction Unavailable",
      "The Central Bank cannot process withdrawals right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return;
  }
  const balRes = platform.engine.getBalance(accountId);
  const coins = balRes.ok ? balRes.value.coins : 0;
  const maxDiamondsByCoins = Math.floor(coins / 10);
  if (maxDiamondsByCoins <= 0) {
    const backRes = await showMessage(
      player,
      "\xA7cInsufficient Balance",
      `Your balance is \xA76${coins} coins\xA7c.
Minimum withdrawal is 10 coins (1 diamond).`,
      "Back to Teller"
    );
    if (backRes === 0) {
      SessionManager.release(player);
      await openTellerMenu(player, platform);
    }
    return;
  }
  const capacity = platform.inventory.getDiamondCapacity(accountId);
  if (capacity <= 0) {
    await showMessage(
      player,
      "\xA7cInventory Full",
      "Your inventory has no room to receive diamonds. Please make space before withdrawing.",
      "Back to Teller"
    );
    return;
  }
  const allowedDiamonds = Math.min(maxDiamondsByCoins, capacity);
  const modal = new ModalFormData().title("\xA7bWithdraw Diamonds").slider(
    `Select diamonds to withdraw (Max: ${allowedDiamonds}):`,
    1,
    allowedDiamonds,
    { defaultValue: 1 }
  ).submitButton("Review Withdrawal");
  const modalRes = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return;
  const rawQty = modalRes.formValues[0];
  const withdrawDiamonds = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (withdrawDiamonds < 1 || withdrawDiamonds > allowedDiamonds) {
    player.sendMessage("\xA7cInvalid withdrawal quantity.");
    return;
  }
  const coinsToDebit = withdrawDiamonds * 10;
  const confirmForm = new MessageFormData().title("\xA7bConfirm Diamond Withdrawal").body(
    `\xA7eWithdrawal Summary:

\xA77Diamonds to Receive: \xA7b${withdrawDiamonds} diamonds
\xA77Coins to Debit: \xA76-${coinsToDebit} coins
\xA77Remaining Balance: \xA76${coins - coinsToDebit} coins

\xA7fDo you confirm this withdrawal?`
  ).button1("\xA7aConfirm Withdrawal").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) {
    player.sendMessage("\xA77Withdrawal cancelled.");
    return;
  }
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cWithdrawal failed: bank availability changed.");
    return;
  }
  const freshCapacity = platform.inventory.getDiamondCapacity(accountId);
  if (freshCapacity < withdrawDiamonds) {
    player.sendMessage("\xA7cWithdrawal failed: inventory capacity changed.");
    return;
  }
  const result = platform.engine.withdraw(accountId, coinsToDebit);
  if (!result.ok) {
    player.sendMessage(`\xA7cWithdrawal failed: ${result.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  await showMessage(
    player,
    "\xA7aWithdrawal Successful",
    `\xA77Dispensed: \xA7b${result.value.diamondCountDispensed} diamonds
\xA77Coins Debited: \xA76-${result.value.coinsDebited}
\xA77New Balance: \xA76${result.value.newBalanceCoins} coins
\xA78Operation ID: ${result.value.opId}`,
    "Close"
  );
}
async function handleCardIssueFlow(player, platform) {
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cVisit the active bank teller to request a card.");
    return;
  }
  const now = Date.now();
  const lastIssued = cardIssueCooldowns.get(player.id) ?? 0;
  if (now - lastIssued < CARD_COOLDOWN_MS) {
    const remainingSec = Math.ceil((CARD_COOLDOWN_MS - (now - lastIssued)) / 1e3);
    await showMessage(
      player,
      "\xA7cCard Issuance Cooldown",
      `Please wait \xA7e${remainingSec} seconds\xA77 before requesting another Bank Card.`,
      "Back to Teller"
    );
    return;
  }
  const alreadyHasCard = platform.inventory.hasItem(
    platform.account(player),
    (item) => item.typeId === "economy:bank_card",
    1
  );
  if (alreadyHasCard) {
    await showMessage(
      player,
      "\xA7eBank Card In Inventory",
      "You already have a Central Bank Card in your inventory.\nCards are reusable and read-only.",
      "Back to Teller"
    );
    return;
  }
  try {
    const cardStack = new ItemStack("economy:bank_card", 1);
    const delivery = platform.inventory.addItem(platform.account(player), cardStack);
    if (!delivery.success || delivery.overflowCount > 0) {
      await showMessage(
        player,
        "\xA7cInventory Full",
        "Your inventory has no empty slots to receive the Bank Card.",
        "Back to Teller"
      );
      return;
    }
    cardIssueCooldowns.set(player.id, now);
    player.sendMessage(
      "\xA7a[Central Bank] Bank Card issued! You can use it within the 2048x2048 Overworld zone to inspect your balance and stall listings."
    );
  } catch {
    player.sendMessage("\xA7cUnable to issue Bank Card at this time.");
  }
}
async function handleRecoveryFlow(player, platform, accountId) {
  if (!player.isValid) return;
  const recoveries = platform.engine.getRecoveryEntries(accountId);
  const pending = recoveries.filter((r) => r.status === "PENDING");
  if (pending.length === 0) {
    await showMessage(
      player,
      "\xA7dItem Recovery Vault",
      "No pending recovery items found for your account.\nAll transactions are clean and reconciled.",
      "Back to Teller"
    );
    return;
  }
  const form = new ActionFormData().title("\xA7dPending Item Recoveries").body(`\xA7eFound \xA7f${pending.length}\xA7e quarantined item(s) awaiting claim:
Select an item to claim to your inventory:`);
  for (const r of pending) {
    const itemName = r.itemPreview.nameTag || r.itemPreview.typeId;
    form.button(`\xA7f${itemName} x${r.count}
\xA77Reason: ${r.reason}`, "textures/items/chest");
  }
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  const selectedEntry = pending[res.selection];
  if (!selectedEntry) return;
  const confirmForm = new MessageFormData().title("\xA7dClaim Quarantined Item").body(
    `\xA7eItem Details:
\xA77Item: \xA7f${selectedEntry.itemPreview.nameTag || selectedEntry.itemPreview.typeId} x${selectedEntry.count}
\xA77Reason: \xA77${selectedEntry.reason}
\xA77Recovery ID: \xA78${selectedEntry.recoveryId}

\xA7fClaim this item into your inventory?`
  ).button1("\xA7aClaim Item").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) return;
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cClaim failed: bank conditions changed.");
    return;
  }
  const claimRes = platform.engine.claimRecoveryItem(accountId, selectedEntry.recoveryId);
  if (!claimRes.ok) {
    player.sendMessage(`\xA7cClaim failed: ${claimRes.error.message}`);
    return;
  }
  player.sendMessage(`\xA7a[Recovery] Successfully retrieved \xA7f${selectedEntry.itemPreview.typeId} x${claimRes.value.count}\xA7a!`);
}
async function showMessage(player, title, body, buttonText) {
  const form = new MessageFormData().title(title).body(body).button1(buttonText).button2("Close");
  const res = await form.show(player);
  return res.selection;
}

// server-addons/economy/src/gameplay/admin_recovery_tools.ts
var AUDIT_PROPERTY_KEY = "bank:op_audit_records";
var MAX_AUDIT_RECORDS = 100;
function isOperator(player) {
  return Boolean(
    player && player.isValid && player.playerPermissionLevel === 2 /* Operator */
  );
}
function readAuditRecords() {
  const raw = world.getDynamicProperty(AUDIT_PROPERTY_KEY);
  if (raw === void 0) return [];
  if (typeof raw !== "string") throw new Error("Operator audit property has invalid type");
  const records = JSON.parse(raw);
  if (!Array.isArray(records) || records.length > MAX_AUDIT_RECORDS || records.some((record) => !record || typeof record.reason !== "string" || typeof record.operatorId !== "string" || typeof record.action !== "string")) throw new Error("Operator audit is corrupt; restore matching backup before changes");
  return records;
}
function appendAuditRecord(record) {
  try {
    const records = readAuditRecords();
    records.push({ ...record, reason: record.reason.slice(0, 512), error: record.error?.slice(0, 256) });
    while (records.length > MAX_AUDIT_RECORDS || JSON.stringify(records).length > 9500) records.shift();
    const payload = JSON.stringify(records);
    world.setDynamicProperty(AUDIT_PROPERTY_KEY, payload);
    return world.getDynamicProperty(AUDIT_PROPERTY_KEY) === payload;
  } catch {
    return false;
  }
}

// server-addons/economy/src/gameplay/blocked_recovery_review.ts
function isRecoveryReady(platform) {
  try {
    const bank = platform?.bank;
    const engine = platform?.engine;
    if (!bank || !engine) return false;
    if (typeof bank.isMaintenance !== "function" || !bank.isMaintenance()) return false;
    const diag = engine.getDiagnostics?.();
    if (!diag?.invariantHolds || engine.isFrozen?.() || engine.getLedger?.()?.corrupted) return false;
    if (typeof engine.getFencedOpIds === "function") {
      const fenced = engine.getFencedOpIds();
      if (Array.isArray(fenced) && fenced.length > 0) return false;
    }
    if (typeof bank.getEscrowContainer !== "function") return false;
    for (let index = 0; index < 80; index++) {
      const container = bank.getEscrowContainer(index);
      if (!container || container.size !== 27) return false;
    }
    return true;
  } catch {
    return false;
  }
}
async function reviewBlockedRecovery(player, platform, recoveryId) {
  if (!isOperator(player)) return;
  if (!isRecoveryReady(platform)) {
    player.sendMessage("\xA7cRecovery not ready: bank maintenance, vault availability, or engine health check failed.");
    return;
  }
  const ledger = platform?.engine?.getLedger?.();
  const initialRecord = ledger?.recoveries?.get?.(recoveryId);
  if (!initialRecord || initialRecord.status !== "BLOCKED") {
    player.sendMessage(`\xA7cCannot review incident ${recoveryId}: record not found or not in reviewable blocked state.`);
    return;
  }
  const snapshot = {
    serialized: JSON.stringify(initialRecord),
    status: initialRecord.status,
    opId: initialRecord.opId,
    count: initialRecord.count,
    escrowSlotKey: initialRecord.escrowSlotKey,
    reason: initialRecord.reason,
    ownerAccountId: initialRecord.ownerAccountId
  };
  const notice = `\xA7cMANUAL EXTERNAL PROOF ONLY \u2014 NOT A MATHEMATICAL OR CRYPTOGRAPHIC GUARANTEE
\xA7eOperator attestation and core presence check required. System will NOT mint, reissue, or refund items.

\xA77Incident: \xA7f${recoveryId} \xA77| Owner: \xA7f${snapshot.ownerAccountId ?? "unknown"}
\xA77Item: \xA7f${initialRecord.itemPreview?.typeId ?? "item"} x${snapshot.count} \xA77| Key: \xA78${snapshot.escrowSlotKey ?? "none"}
\xA77Original Reason: \xA77${snapshot.reason ?? "none"}

\xA7fSelect explicit review action:`;
  const form = new ModalFormData().title("\xA7dBlocked Recovery Review").dropdown(notice, ["-- Select Action --", "APPROVE", "REJECT"], { defaultValueIndex: 0 }).textField(
    "\xA7eExternal Investigation Reason (16-512 chars):\n\xA77Document off-chain / ticket / physical check details",
    "Enter reason (min 16 chars)...",
    { defaultValue: "" }
  ).toggle("\xA7c[Required] Physical untouched escrow verified in loaded vault", { defaultValue: false }).toggle("\xA7c[Required] Confirmed no source or recipient duplication", { defaultValue: false }).toggle("\xA7c[Required for REJECT] Acknowledge irreversible entitlement loss (items stay reserved)", { defaultValue: false });
  if (!isOperator(player)) return;
  const res = await form.show(player);
  if (!isOperator(player)) return;
  if (res.canceled || !res.formValues) return;
  const [actionIdx, rawReason, untouchedVerified, noDupVerified, irreversibleLossConfirmed] = res.formValues;
  let action;
  if (actionIdx === 1) {
    action = "APPROVE";
  } else if (actionIdx === 2) {
    action = "REJECT";
  } else {
    player.sendMessage("\xA7cReview refused: must explicitly select APPROVE or REJECT.");
    return;
  }
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length < 16 || reason.length > 512) {
    player.sendMessage("\xA7cReview refused: external investigation reason must be between 16 and 512 characters.");
    return;
  }
  if (untouchedVerified !== true) {
    player.sendMessage("\xA7cReview refused: physical untouched escrow verification required.");
    return;
  }
  if (noDupVerified !== true) {
    player.sendMessage("\xA7cReview refused: no duplicate delivery confirmation required.");
    return;
  }
  if (action === "REJECT" && irreversibleLossConfirmed !== true) {
    player.sendMessage("\xA7cReview refused: REJECT write-off requires explicit acknowledgment of irreversible entitlement loss.");
    return;
  }
  if (!isRecoveryReady(platform)) {
    player.sendMessage("\xA7cRecovery aborted: bank or engine state became unhealthy during review.");
    return;
  }
  const currentRecord = platform?.engine?.getLedger?.()?.recoveries?.get?.(recoveryId);
  if (!currentRecord || JSON.stringify(currentRecord) !== snapshot.serialized || currentRecord.status !== snapshot.status || currentRecord.opId !== snapshot.opId || currentRecord.count !== snapshot.count || currentRecord.escrowSlotKey !== snapshot.escrowSlotKey || currentRecord.reason !== snapshot.reason || currentRecord.ownerAccountId !== snapshot.ownerAccountId) {
    player.sendMessage("\xA7cRecovery aborted: incident record was modified or removed during review.");
    return;
  }
  if (action === "APPROVE" && (!currentRecord.escrowSlotKey || currentRecord.escrowSlotKey.trim() === "")) {
    player.sendMessage("\xA7cCannot approve incident: missing or empty escrow slot key.");
    return;
  }
  const auditAction = action === "APPROVE" ? "RECOVERY_APPROVE" : "RECOVERY_REJECT";
  const operatorId = player.id ?? player.name;
  const attemptOk = appendAuditRecord({
    timestamp: Date.now(),
    operatorId,
    operatorName: player.name,
    action: auditAction,
    targetId: recoveryId,
    reason,
    status: "ATTEMPTED"
  });
  if (!attemptOk) {
    player.sendMessage("\xA7cAudit write failure: action refused before execution.");
    return;
  }
  const result = platform.engine.reviewRecoveryIncident(operatorId, recoveryId, action);
  if (result && result.ok === true) {
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "COMMITTED"
    });
    player.sendMessage(`\xA7a[Admin] Incident ${recoveryId} ${action === "APPROVE" ? "approved" : "rejected and written off"}.`);
  } else {
    const errorMsg = result?.error?.message ?? (typeof result?.error === "string" ? result.error : "Engine rejected recovery review");
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "FAILED",
      error: String(errorMsg).slice(0, 256)
    });
    player.sendMessage(`\xA7cReview error: ${errorMsg}`);
  }
}

// server-addons/economy/src/gameplay/chat_and_commands.ts
var richCooldowns = /* @__PURE__ */ new Map();
var RICH_COOLDOWN_MS = 1e4;
var registeredPlatform;
function setGameplayPlatform(platform) {
  registeredPlatform = platform;
}
function initializeChatAndBroadcasts(platform) {
  setGameplayPlatform(platform);
  const beforeEvents = world.beforeEvents;
  if (beforeEvents && typeof beforeEvents["chatSend"] === "object" && beforeEvents["chatSend"] !== null) {
    const chatSignal = beforeEvents["chatSend"];
    chatSignal.subscribe((ev) => {
      const msg = ev.message.trim();
      if (!msg.startsWith("!")) return;
      const lower = msg.toLowerCase();
      if (lower === "!rich" || lower === "!leaderboard" || lower === "!bal" || lower === "!balance" || lower === "!bank" || lower.startsWith("!shop") || lower.startsWith("!admin")) {
        ev.cancel = true;
        system.run(() => {
          handleChatAlias(ev.sender, msg, platform);
        });
      }
    });
  } else {
  }
  system.runInterval(() => {
    if (world.getAllPlayers().length === 0) return;
    const data = getRankedLeaderboard(platform);
    const top5 = data.entries.slice(0, 5);
    let broadcast = `\xA76[SMP Wealth Registry]\xA7r Top Account Holdings:
`;
    for (const e of top5) {
      broadcast += ` \xA7e#${e.rank} \xA7f${e.displayName} \xA77\u2014 \xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77)
`;
    }
    broadcast += `\xA77Total Circulating Coins: \xA76${data.totalCoins.toLocaleString()} \xA77(\xA7b${data.totalDiamonds.toLocaleString()} diamonds\xA77)`;
    world.sendMessage(broadcast);
  }, 36e3);
}
function handleChatAlias(sender, message, platform) {
  if (!sender.isValid) return;
  const parts = message.split(" ");
  const cmd = parts[0].toLowerCase();
  switch (cmd) {
    case "!rich":
    case "!leaderboard":
      executeLeaderboardCommand(sender, platform);
      break;
    case "!bal":
    case "!balance": {
      const accountId = platform.account(sender);
      const balRes = platform.engine.getBalance(accountId);
      const coins = balRes.ok ? balRes.value.coins : 0;
      const diamonds = coins / 10;
      const recoveries = platform.engine.getRecoveryEntries(accountId).filter((r) => r.status === "PENDING").length;
      let msg = `\xA76[Central Bank]\xA7r Balance: \xA76${coins.toLocaleString()} coins \xA77(\xA7b${diamonds.toLocaleString()} diamonds\xA77)`;
      if (recoveries > 0) {
        msg += `
\xA7d\u26A0 You have ${recoveries} quarantined item(s) awaiting claim at the Bank Teller!`;
      }
      sender.sendMessage(msg);
      break;
    }
    case "!bank": {
      const status = platform.status();
      const state = platform.bank.getState();
      const isMaint = platform.bank.isMaintenance();
      sender.sendMessage(
        `\xA76[Central Bank]\xA7r Status: \xA7f${status}\xA7r | Maintenance: \xA7f${isMaint ? "\xA7cENABLED" : "\xA7aDISABLED"}\xA7r
` + (state ? `\xA77Location: \xA7f(${state.cx}, ${state.origin.y}, ${state.cz}) in \xA7f${state.dimension}\xA7r` : `\xA7eBank structure uncommissioned.`)
      );
      break;
    }
    case "!shop": {
      sender.sendMessage(
        `\xA76[Market Stalls]\xA7r Visit the Central Bank to claim a stall and list items.
\xA77Commands: \xA7f!balance\xA77, \xA7f!rich\xA77, \xA7f!bank\xA77.`
      );
      break;
    }
  }
}
function executeLeaderboardCommand(player, platform) {
  const now = Date.now();
  if (player) {
    const lastTime = richCooldowns.get(player.id) ?? 0;
    if (now - lastTime < RICH_COOLDOWN_MS) {
      const remainingSec = Math.ceil((RICH_COOLDOWN_MS - (now - lastTime)) / 1e3);
      player.sendMessage(`\xA77Please wait \xA7e${remainingSec}s\xA77 before requesting the public leaderboard again.`);
      return;
    }
    richCooldowns.set(player.id, now);
  }
  const data = getRankedLeaderboard(platform);
  const top5 = data.entries.slice(0, 5);
  let publicMsg = `\xA76[SMP Wealth Registry]\xA7r Top Accounts:
`;
  for (const e of top5) {
    publicMsg += ` \xA7e#${e.rank} \xA7f${e.displayName} \xA77\u2014 \xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77)
`;
  }
  publicMsg += `\xA77Circulating Supply: \xA76${data.totalCoins.toLocaleString()} coins \xA77(\xA7b${data.totalDiamonds.toLocaleString()} diamonds\xA77)`;
  world.sendMessage(publicMsg);
  if (player && player.isValid) {
    const myAccountId = platform.account(player);
    const myEntry = data.entries.find((e) => e.accountId === myAccountId);
    if (myEntry) {
      player.sendMessage(
        `\xA7e[Your Wealth] \xA77Rank: \xA7f#${myEntry.rank} \xA77| Balance: \xA76${myEntry.coins.toLocaleString()} coins \xA77(\xA7b${myEntry.diamonds} diamonds\xA77, \xA7a${myEntry.percentOfSupply} of supply\xA77)`
      );
    } else {
      player.sendMessage("\xA7e[Your Wealth] \xA77No account recorded in registry.");
    }
  }
}

// reviews/addon-system-audit-2026-10-24/reproduce.ts
var serial = 0;
function fixture() {
  const messages = [];
  const player = { id: `audit-${++serial}`, name: "AuditOperator", isValid: true, playerPermissionLevel: 2 /* Operator */, sendMessage: (s) => messages.push(s) };
  return { player, messages };
}
(0, import_node_test.test)("CONFIRMED: Back to Teller button closes flow without reopening teller", async () => {
  const { player } = fixture();
  let actions = 0;
  let label = "";
  ActionFormData.prototype.show = async function() {
    actions++;
    return { selection: 0, canceled: false };
  };
  MessageFormData.prototype.show = async function() {
    label = this.btn1;
    return { selection: 0, canceled: false };
  };
  await openTellerMenu(player, { account: () => player.id, engine: { getBalance: () => ({ ok: true, value: { coins: 10 } }) }, bank: { isMaintenance: () => true, canMutate: () => false } });
  import_strict.default.equal(label, "Back to Teller");
  import_strict.default.equal(actions, 1);
});
(0, import_node_test.test)("CONFIRMED: failed balance lookup is presented as zero coins", async () => {
  const { player } = fixture();
  let body = "";
  ActionFormData.prototype.show = async function() {
    body = this.bodyText;
    return { canceled: true };
  };
  await openTellerMenu(player, { account: () => player.id, engine: { getBalance: () => ({ ok: false, error: { message: "Ledger unavailable" } }) }, bank: { isMaintenance: () => true, canMutate: () => false } });
  import_strict.default.match(body, /Account Balance:.*0 coins/);
  import_strict.default.doesNotMatch(body, /Ledger unavailable/);
});
(0, import_node_test.test)("CONFIRMED: !admin is swallowed without opening admin or feedback", () => {
  const { player, messages } = fixture();
  let actions = 0;
  ActionFormData.prototype.show = async function() {
    actions++;
    return { canceled: true };
  };
  world.beforeEvents.chatSend.listeners = [];
  initializeChatAndBroadcasts({});
  const ev = { sender: player, message: "!admin", cancel: false };
  for (const cb of world.beforeEvents.chatSend.listeners) cb(ev);
  import_strict.default.equal(ev.cancel, true);
  import_strict.default.equal(actions, 0);
  import_strict.default.equal(messages.length, 0);
});
(0, import_node_test.test)("CONFIRMED: REJECT demands untouched-escrow attestation although write-off is requested", async () => {
  const { player, messages } = fixture();
  let reviews = 0;
  ModalFormData.prototype.show = async () => ({ canceled: false, formValues: [2, "Confirmed lost escrow after external investigation", false, false, true] });
  const record = { recoveryId: "r", status: "BLOCKED", opId: "o", count: 1, escrowSlotKey: "", ownerAccountId: "a", reason: "Missing stack", itemPreview: { typeId: "minecraft:diamond" } };
  await reviewBlockedRecovery(player, { bank: { isMaintenance: () => true, getEscrowContainer: () => ({ size: 27 }) }, engine: { getDiagnostics: () => ({ invariantHolds: true }), isFrozen: () => false, getFencedOpIds: () => [], getLedger: () => ({ corrupted: false, recoveries: /* @__PURE__ */ new Map([["r", record]]) }), reviewRecoveryIncident: () => {
    reviews++;
    return { ok: true };
  } } }, "r");
  import_strict.default.equal(reviews, 0);
  (0, import_strict.default)(messages.some((s) => s.includes("untouched escrow verification required")));
});
