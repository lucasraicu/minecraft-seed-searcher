import {withListingStock} from './listing_shelf_transaction.js';
import {openCompetitionSetup} from './competition_setup.js';
import {openCivicSetup} from './civic_setup.js';
import {openFinishBankSetup} from './bank_setup.js';
import {openStorefrontSetup} from './storefront_setup.js';
import {openStaffReserveSetup} from './staff_reserve_setup.js';
import {BANK_LAYOUT} from '../runtime/layout.js';
import {openStructurePlacement} from './civic_placement_ui.js';
/**
 * Central Bank & Player Economy — Administrative UI
 * Implements bank status/diagnostics, placement preview & registration,
 * commissioning with manual external claim acknowledgement, maintenance toggle,
 * give/take in multiples of 10, stall foreclosure preview/confirm, and
 * safe audit/recovery incident resolution with core supported proof.
 */

import {
  ActionFormData,
  FormCancelationReason,
  MessageFormData,
  ModalFormData,
  type ActionFormResponse,
  type MessageFormResponse,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import { type Player, PlayerPermissionLevel, ItemStack, system, world } from "@minecraft/server";
import {changeMenuInventory} from '../runtime/menu_inventory.js';
export const graveRetentionWarning = '§cGraves cannot collect dropped inventory while Keep Inventory is off. Run /gamerule keepinventory true.';
import type { EconomyPlatform, QuarantineRecord } from "./types.js";
import {
  SessionManager,
  validateIntegerText,
  validateCoordinateText,
} from "./validation.js";
import { reviewBlockedRecovery } from "./blocked_recovery_review.js";
import { isValidDateKey, utcEpochToChicagoCivil } from '../core/lottery_schedule.js';
import { showOperatorCrownCalendar } from './crown_auction_ui.js';
import { openRecoveryTools } from "./admin_recovery_tools.js";

function adminErrorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}

function delayTicks(ticks: number): Promise<void> {
  return new Promise((resolve) => {
    system.runTimeout(() => resolve(), ticks);
  });
}

async function showAdminFormWithRetry(
  player: Player,
  form: ActionFormData,
  maxAttempts = 10,
  intervalTicks = 10
): Promise<ActionFormResponse | null> {
  const token=SessionManager.token(player);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!player.isValid||!SessionManager.isCurrent(player,token)) return null;
    if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) {
      player.sendMessage("§cAccess denied: Player is not a server Operator.");
      return null;
    }

    const res = await form.show(player);
    if (!player.isValid||!SessionManager.isCurrent(player,token)) return null;
    if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) { player.sendMessage("§cAccess denied: Player is not a server Operator."); return null; }
    if (!res.canceled) return res;

    const isBusy =
      res.cancelationReason === FormCancelationReason.UserBusy ||
      (res.cancelationReason as string) === "UserBusy";

    console.warn(`[AdminUI] Form canceled (attempt ${attempt}/${maxAttempts}, reason=${res.cancelationReason})`);

    if (!isBusy) return null; // UserClosed or intentional dismiss: no retry
    if (attempt < maxAttempts) await delayTicks(intervalTicks);
  }

  if (player.isValid) {
    player.sendMessage("§c[Admin] UI busy (chat/screen active). Please try !admin again.");
  }
  return null;
}

/**
 * Main entrance to Central Bank operator administration form.
 */
type AdminPage='home'|'setup'|'audit'|'structures'|'civic';
const rememberedAdminPage=new Map<string,AdminPage>();
export function issueAdminReopenTool(player:Player):void{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');
 const inventory=player.getComponent('minecraft:inventory')?.container;
 if(!inventory)throw Error('Inventory is unavailable');
 let empty=-1;
 for(let slot=0;slot<inventory.size;slot++){
  const item=inventory.getItem(slot);
  if(item?.typeId==='economy:admin_tool'){player.sendMessage('§eUse your Admin Tool to resume the last admin page.');return;}
  if(!item&&empty<0)empty=slot;
 }
 if(empty<0)throw Error('Make one empty inventory slot for the Admin Tool');
 const item=new ItemStack('economy:admin_tool',1);item.keepOnDeath=true;
 inventory.setItem(empty,item);
 if(inventory.getItem(empty)?.typeId!=='economy:admin_tool')throw Error('Tool write could not be verified; inspect inventory before retrying');
 player.sendMessage('§aAdmin Tool added. Close the menu to build, then use the tool to resume your last page.');
}
/** Resume stores navigation only; no transaction inputs or confirmations survive. */
export async function openAdminMenu(player:Player,platform:EconomyPlatform,resume=false):Promise<void>{
 let page:AdminPage|undefined=resume?(rememberedAdminPage.get(player.id)??'home'):'home';
 while(page&&player.isValid){
  if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator){player.sendMessage('§cAccess denied: Player is not a server Operator.');return;}
  if(!SessionManager.acquire(player,'admin')){player.sendMessage('§e[Admin] You already have an open menu.');return;}
  const sessionToken=SessionManager.token(player);
  let actionStarted=false;
  try{
   if(rememberedAdminPage.size>=128&&!rememberedAdminPage.has(player.id))rememberedAdminPage.delete(rememberedAdminPage.keys().next().value!);
   rememberedAdminPage.set(player.id,page);
   if(page==='setup'){page=await handleSetupFlow(player,platform);continue;}
   if(page==='audit'){page=await handleAuditQuarantineFlow(player,platform);continue;}
   if(page==='structures'){await openStructurePlacement(player,platform);if(player.isValid)player.sendMessage('§7Use the Admin Tool to resume Structure Placement after building.');return;}
   if(page==='civic'){await openCivicSetup(player);if(player.isValid)player.sendMessage('§7Use the Admin Tool to resume Civic Setup after marking corners.');return;}
    const form = new ActionFormData()
      .title("Bank · Administration")
      .body(world.gameRules?.keepInventory === false ? graveRetentionWarning : "Operator tools. Changes here affect every player.")
      .button("§eDiagnostics & Status\n§7View health metrics & ledger stats", "textures/items/book_enchanted")
      .button("§bBank Setup & Commission\n§7Placement preview, register & commission", "textures/items/compass_item")
      .button("§6Maintenance Mode\n§7Enable or disable transactions", "textures/items/redstone_dust")
      .button("§aAdjust Coins (Give / Take)\n§7Multiples of 10 with reserve sync", "textures/items/gold_ingot")
      .button("§cForeclose Market Stall\n§7Preview stock and seize stall", "textures/blocks/iron_bars")
      .button("§dAudit Log & Quarantines\n§7Review operations & incident proofs", "textures/items/paper")
      .button("§5Recovery & Diagnostics\n§7Fenced ops & machine diagnostics", "textures/items/recovery_compass_item")
      .button("§bMilestone Attestation Gateway\n§7Operator proof audit & BA sync", "textures/items/totem")
      .button("§bStructure Placement\n§7Arena, gazebo, hub, map & bounty board", "textures/items/compass_item")
      .button("§bTown & Civic Structures\n§7Mark town corners or register structures", "textures/items/compass_item")
      .button("Get Admin Tool\n§7Resume this menu after building", "textures/items/compass_item")
      .button("Start Crown Auction", "textures/items/gold_ingot")
      .button("Close");


   const response=await showAdminFormWithRetry(player,form);
   if(!response||response.selection===undefined||response.selection===12)return;
   actionStarted=true;
   switch(response.selection){
    case 0: page=await handleDiagnosticsFlow(player,platform);break;
    case 1: page='setup';break;
    case 2: await handleMaintenanceFlow(player,platform);break;
    case 3: await handleGiveTakeFlow(player,platform);break;
    case 4: await handleForeclosureFlow(player,platform);break;
    case 5: page='audit';break;
    case 6: await openRecoveryTools(player,platform,undefined,'fenced');break;
    case 7: await openRecoveryTools(player,platform,undefined,'milestones');break;
    case 8: page='structures';break;
    case 9: page='civic';break;
    case 10: await changeMenuInventory(player,()=>issueAdminReopenTool(player));break;
    case 11: await manageCrownCalendar(player, platform);break;
    default:return;
   }
  }catch(error){
   const reason=adminErrorMessage(error);
   console.error(`[ECONOMY_ADMIN] ${actionStarted?'Action':'Menu'} failed: ${reason}`);
   if(player.isValid)player.sendMessage(`§c[Admin] ${actionStarted?'Action failed':'Could not open the menu'}: ${reason}. Inspect the saved result before trying again.`);
   return;
  }finally{if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player.id);}
 }
}

async function manageCrownCalendar(player: Player, platform: EconomyPlatform): Promise<void> {
  const token = SessionManager.token(player);
  const allowed = () => player.isValid && player.playerPermissionLevel === PlayerPermissionLevel.Operator
    && SessionManager.isCurrent(player, token);
  const calendar = platform.engine.getLedger().auctionCalendar;
  const today = () => utcEpochToChicagoCivil(Date.now()).dateKey;
  const canSchedule = !calendar || calendar.firstChicagoDate > today();
  const menu = new ActionFormData().title('Crown Auction')
    .body(calendar ? `First day: ${calendar.firstChicagoDate} (Chicago)` : 'Choose the first Chicago date for the 24 daily lots.')
    .button('View full calendar', 'textures/items/book_normal');
  if (canSchedule) menu.button(calendar ? 'Change first day' : 'Choose first day', 'textures/items/clock_item');
  const choice = await menu.button('Back').show(player);
  if (!allowed() || choice.canceled) return;
  if (choice.selection === 0) { await showOperatorCrownCalendar(player, allowed); return; }
  if (choice.selection !== 1 || !canSchedule) return;
  const input = await new ModalFormData().title('First auction day')
    .textField('Chicago date (YYYY-MM-DD)', today(), { defaultValue: calendar?.firstChicagoDate ?? today() })
    .submitButton('Review date').show(player);
  if (!allowed() || input.canceled) return;
  const date = String(input.formValues?.[0] ?? '').trim();
  if (!isValidDateKey(date) || date < today()) { player.sendMessage('Choose today or a future Chicago date.'); return; }
  const confirm = await new MessageFormData().title('Start Crown Auction?')
    .body(`Day one is ${date} in Chicago. The calendar locks when day one starts.`)
    .button1('Save first day').button2('Cancel').show(player);
  if (!allowed() || confirm.canceled || confirm.selection !== 0) return;
  const live = platform.engine.getLedger().auctionCalendar;
  if (live?.calendarId !== calendar?.calendarId || live?.configuredAt !== calendar?.configuredAt || date < today())
    throw Error('The calendar or date changed. Reopen the auction setup.');
  const result = platform.engine.configureCrownCalendar(platform.account(player), `crown_${date}`, date);
  player.sendMessage(result.ok ? `Crown Auction day one is ${date} (Chicago).` : result.error.message);
}

/**
 * Diagnostics & Status Flow
 */
async function handleDiagnosticsFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<AdminPage|undefined> {
  if (!player.isValid) return;

  const diag = platform.engine.getDiagnostics();
  const state = platform.bank.getState();
  const isMaint = platform.bank.isMaintenance();
  const comm = platform.engine.getBankCommission();

  const body =
    `§6=== Central Bank Diagnostics ===\n` +
    `§7System Health: §f${diag.healthy ? "§aHEALTHY" : "§cUNHEALTHY"}\n` +
    `§7Maintenance Mode: §f${isMaint ? "§cENABLED" : "§aDISABLED"}\n` +
    `§7Bank Commissioned: §f${comm?.commissioned ? "§aYES" : "§cNO"}\n` +
    `§7Placement: §f${state ? `(${state.cx}, ${state.origin.y}, ${state.cz}) in ${state.dimension}` : "Unset"}\n\n` +
    `§eEconomy Ledger Invariants:\n` +
    `§7Total Accounts: §f${diag.totalAccounts}\n` +
    `§7Circulating Coins: §6${diag.totalCoins.toLocaleString()}\n` +
    `§7Virtual Reserve: §b${diag.reserveDiamonds.toLocaleString()} diamonds\n` +
    `§7Invariant Holds (Coins = 10x Diamonds): §f${diag.invariantHolds ? "§aYES" : "§cNO (DISCREPANCY!)"}\n` +
    (diag.discrepancyCoins !== 0 ? `§cDiscrepancy: ${diag.discrepancyCoins} coins\n` : "") +
    `\n§eMarket State:\n` +
    `§7Active Stalls: §f${diag.activeStalls}\n` +
    `§7Active Lots: §f${diag.activeLots}\n` +
    `§7Quarantine Count: §f${diag.quarantineCount} (§e${diag.pendingQuarantineCount} pending§f)\n` +
    `§7Ledger Generation: §7${diag.currentGeneration}`;

  const form = new MessageFormData()
    .title("Bank Diagnostics")
    .body(body)
    .button1("Back to Admin")
    .button2("Close");

  const res: MessageFormResponse = await form.show(player);
  return !res.canceled&&res.selection===0?'home':undefined;
}

/**
 * Bank Setup & Commissioning Flow
 */
async function handleSetupFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<AdminPage|undefined> {
  const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&SessionManager.isCurrent(player,token);
  if (!allowed()) return;

  const form = new ActionFormData()
    .title("Bank Setup & Commissioning")
    .body("§fSelect bank setup stage:")
    .button("§e1. Placement Preview\n§7Survey terrain & verify bounds", "textures/items/compass_item")
    .button("§b2. Register Manual Placement\n§7Record structure origin", "textures/items/sign")
    .button("§a3. Commission Bank\n§7Confirm external claim & activate", "textures/items/emerald")
    .button("Finish Bank Setup\n40 bays · 160 pairs · commission", "textures/blocks/chest_front")
    .button("Link Counter & Shelf\nPlacement mode and numbered bay linking", "textures/items/sign")
    .button("Staff Diamond Reserve\nRegister an empty protected staff chest", "textures/items/diamond")
    .button("Competitive season & Ascension\nPreview launch or enable funded cycles")
    .button("§7Back to Admin", "textures/ui/cancel").button("Close");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined||!allowed()) return;
  if(res.selection===7)return 'home';
  if(res.selection===8)return;

  if (res.selection === 0) {
    // Placement preview
    const modal = new ModalFormData()
      .title("Bank Placement Preview")
      .textField("Structure origin X (whole number; negatives allowed):", "0", { defaultValue: "0" })
      .textField("Structure origin Z (whole number; negatives allowed):", "0", { defaultValue: "0" })
      .submitButton("Calculate Bounds");

    const mRes: ModalFormResponse = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return 'setup';

    const vX = validateCoordinateText(String(mRes.formValues[0]), -30000000, 30000000, "Origin X");
    if (!vX.valid) {
      player.sendMessage(`§c${vX.error}`);
      return 'setup';
    }
    const vZ = validateCoordinateText(String(mRes.formValues[1]), -30000000, 30000000, "Origin Z");
    if (!vZ.valid) {
      player.sendMessage(`§c${vZ.error}`);
      return 'setup';
    }

    let preview: ReturnType<EconomyPlatform["bank"]["previewPlacement"]>;
    try {
      preview = platform.bank.previewPlacement(player, vX.value + BANK_LAYOUT.centroidOffset.x, vZ.value + BANK_LAYOUT.centroidOffset.z);
    } catch (error: unknown) {
      const reason = adminErrorMessage(error);
      console.warn(`[ECONOMY_ADMIN] Placement blocked: ${reason}`);
      player.sendMessage(`§c[Bank Setup] Placement blocked: ${reason}`);
      player.sendMessage("§ePrepare the footprint and verify aboveground clearance, or choose another location, then run Placement Preview again. No blocks were changed.");
      return 'setup';
    }

    const confirm = new MessageFormData()
      .title("Confirm Bank Placement")
      .body(
        `§7Summary:\n${preview.summary}\n\n` +
        `§7Calculated Ground Y: §f${preview.groundY}\n` +
        `§cNotice: Placing the bank imports the 33x32x37 structure template.\n` +
        `§fProceed with placement?`
      )
      .button1("§aConfirm Placement")
      .button2("§cCancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return 'setup';

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return 'setup';

    try {
      platform.bank.place(player, preview);
      player.sendMessage("§a[Central Bank] Placement committed successfully.");
    } catch (e: any) {
      const reason = adminErrorMessage(e);
      console.warn(`[ECONOMY_ADMIN] Placement failed: ${reason}`);
      player.sendMessage(`§cPlacement error: ${reason}`);
    }
  } else if (res.selection === 1) {
    // Manual Register
    const modal = new ModalFormData()
      .title("Register Bank Placement")
      .textField("Structure origin X (same as structure load; unrotated):", "0", { defaultValue: "0" })
      .textField("Structure origin Y (the Y used in structure load):", "4", { defaultValue: "4" })
      .textField("Structure origin Z (same as structure load; unrotated):", "0", { defaultValue: "0" })
      .submitButton("Register Bank Coordinates");

    const mRes: ModalFormResponse = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return 'setup';

    const vX = validateCoordinateText(String(mRes.formValues[0]), -30000000, 30000000, "Origin X");
    const vY = validateCoordinateText(String(mRes.formValues[1]), -64, 320, "Ground Y");
    const vZ = validateCoordinateText(String(mRes.formValues[2]), -30000000, 30000000, "Origin Z");

    if (!vX.valid || !vY.valid || !vZ.valid) {
      for (const result of [vX, vY, vZ]) {
        if (!result.valid) player.sendMessage(`§c${result.error}`);
      }
      return 'setup';
    }

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return 'setup';

    try {
      platform.bank.register(player, vX.value + BANK_LAYOUT.centroidOffset.x, vY.value, vZ.value + BANK_LAYOUT.centroidOffset.z);
      player.sendMessage("§a[Central Bank] Registration verified and recorded.");
    } catch (e: any) {
      player.sendMessage(`§cRegistration failed: ${e.message}`);
    }
  } else if (res.selection === 6) {
    await openCompetitionSetup(player,platform);
  } else if (res.selection === 5) {
    await openStaffReserveSetup(player,platform);return;
  } else if (res.selection === 4) {
    await openStorefrontSetup(player,platform);return;
  } else if (res.selection === 3) {
    await openFinishBankSetup(player,platform);return;
  } else if (res.selection === 2) {
    // Commission Bank
    const confirm = new MessageFormData()
      .title("Commission Central Bank")
      .body(
        `§eCommissioning Checklist:\n\n` +
        `§71. Administrative claim established via Land Claim addon\n` +
        `§72. Verified interior layout and stall coordinates\n` +
        `§73. Protected escrow containers loaded and verified\n\n` +
        `§fDo you certify the external administrative claim is configured and acknowledge commissioning?`
      )
      .button1("§aCertify & Commission")
      .button2("§cCancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return 'setup';

    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return 'setup';

    try {
      const result = platform.bank.commission(player, true);
      if (result === "preparing") { player.sendMessage("§eStorage verification is pending. Use Finish Bank Setup for the current40-bay bank."); return 'setup'; }
      platform.bank.refreshDisplays();
      player.sendMessage("§a[Central Bank] Central Bank has been officially COMMISSIONED! Trading is now active.");
    } catch (e: any) {
      player.sendMessage(`§cCommission failed: ${e.message}`);
    }
  }
  return 'setup';
}

/**
 * Maintenance Mode Toggle Flow
 */
async function handleMaintenanceFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&SessionManager.isCurrent(player,token);
  if (!allowed()) return;

  const current = platform.bank.isMaintenance();

  const modal = new ModalFormData()
    .title("Central Bank Maintenance")
    .toggle("Enable Maintenance Mode (Pauses financial & market transactions)", {
      defaultValue: current,
    })
    .submitButton("Update Maintenance Status");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const newStatus = Boolean(res.formValues[0]);
  if (!allowed()) return;

  platform.bank.setMaintenance(player, newStatus);
  platform.bank.refreshDisplays();

  player.sendMessage(
    `§6[Central Bank]§r Maintenance mode set to §f${newStatus ? "§cENABLED" : "§aDISABLED"}§r.`
  );
}

/**
 * Admin Give / Take Coins Flow (strictly multiples of 10 coins)
 */
async function handleGiveTakeFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&SessionManager.isCurrent(player,token);
  if (!allowed()) return;

  const modal = new ModalFormData()
    .title("Adjust Coin Balance")
    .dropdown("Action:", ["Give Coins (Issuance)", "Take Coins (Redemption)"], {
      defaultValueIndex: 0,
    })
    .textField("Target Account ID:", "e.g. account_uuid")
    .textField("Coin Amount (Must be multiple of 10):", "10", { defaultValue: "10" })
    .textField("Reason / Reference:", "Administrative adjustment", {
      defaultValue: "Operator audit adjustment",
    })
    .submitButton("Review Adjustment");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const action = res.formValues[0] === 0 ? "GIVE" : "TAKE";
  const targetAccountId = String(res.formValues[1] ?? "").trim();
  const rawAmount = String(res.formValues[2] ?? "");
  const reason = String(res.formValues[3] ?? "Admin adjustment").trim();

  if (!targetAccountId) {
    player.sendMessage("§cTarget account ID is required.");
    return;
  }

  // STRICT VALIDATION: Multiples of 10
  const validatedAmount = validateIntegerText(rawAmount, 10, 100_000_000, "Amount");
  if (!validatedAmount.valid) {
    player.sendMessage(`§c${validatedAmount.error}`);
    return;
  }

  if (validatedAmount.value % 10 !== 0) {
    player.sendMessage("§cCoin adjustments must be exact multiples of 10 (corresponding to whole diamond reserve units).");
    return;
  }

  const amount = validatedAmount.value;
  const reserveChange = amount / 10;

  const confirm = new MessageFormData()
    .title(`Confirm ${action} Operation`)
    .body(
      `§eOperation Details:\n\n` +
      `§7Action: §f${action}\n` +
      `§7Target Account: §7${targetAccountId}\n` +
      `§7Coin Amount: §6${amount} coins\n` +
      (action === "TAKE" ? `§7Deductions use available coins first, then pending earnings.\n` : "") +
      `§7Reserve Diamond Adjustment: §b${action === "GIVE" ? "+" : "-"}${reserveChange} diamonds\n` +
      `§7Reason: §7${reason}\n\n` +
      `§fCommit this administrative balance adjustment?`
    )
    .button1("§aCommit Adjustment")
    .button2("§cCancel");

  const cRes: MessageFormResponse = await confirm.show(player);
  if (cRes.selection !== 0) return;

  if (!allowed()) return;

  const result =
    action === "GIVE"
      ? platform.engine.adminGiveCoins(player.name, targetAccountId, amount, reason)
      : platform.engine.adminTakeCoins(player.name, targetAccountId, amount, reason);

  if (!result.ok) {
    player.sendMessage(`§cAdjustment failed: ${result.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(
    `§a[Admin] ${action} operation committed successfully.\n` +
    `§7Target Balance: §6${result.value.newBalanceCoins} coins §7| Reserve: §b${result.value.newReserveDiamonds} diamonds.`
  );
}

/**
 * Market Stall Foreclosure Flow
 */
async function handleForeclosureFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  const token=SessionManager.token(player),allowed=()=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator&&SessionManager.isCurrent(player,token);
  if (!allowed()) return;

  const modal = new ModalFormData()
    .title("Foreclose Market Stall")
    .textField("Stall ID to foreclose:", "e.g. stall_01")
    .textField("Reason for foreclosure:", "Abandoned stall", { defaultValue: "Stall abandoned" })
    .submitButton("Preview Foreclosure");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const stallId = String(res.formValues[0] ?? "").trim();
  const reason = String(res.formValues[1] ?? "Operator foreclosure").trim();

  if (!stallId) {
    player.sendMessage("§cStall ID is required.");
    return;
  }

  const ledger = platform.engine.getLedger();
  const stall = ledger.stalls.get(stallId);

  if (!stall) {
    player.sendMessage(`§cStall ${stallId} not found in ledger.`);
    return;
  }

  const ownerAccount = platform.engine.getAccount(stall.ownerAccountId);
  const activeLots = stall.lotIds.length;

  const confirm = new MessageFormData()
    .title("Confirm Stall Foreclosure")
    .body(
      `§c⚠ Foreclosure Preview:\n\n` +
      `§7Stall ID: §f${stall.stallId}\n` +
      `§7Shop Name: §f${stall.displayName}\n` +
      `§7Owner: §f${ownerAccount?.displayName || stall.ownerAccountId}\n` +
      `§7Active Listings: §e${activeLots}\n` +
      `§7Reason: §7${reason}\n\n` +
      `§fNotice: Foreclosure immediately closes all stall lots and transfers all unsold escrow goods to admin recovery barrels.\n\n` +
      `§fExecute foreclosure?`
    )
    .button1("§cExecute Foreclosure")
    .button2("§7Cancel");

  const cRes: MessageFormResponse = await confirm.show(player);
  if (cRes.selection !== 0) return;

  if (!allowed()) return;

  const foreRes = await withListingStock(platform,stallId,()=>{if(!allowed())throw Error('Operator session changed during shelf recall');},()=>platform.engine.forecloseStall(player.name, stallId, reason));
  if (!foreRes.ok) {
    player.sendMessage(`§cForeclosure failed: ${foreRes.error.message}`);
    return;
  }

  platform.stallSelection?.reconcile();
  platform.bank.refreshDisplays();
  player.sendMessage(
    `§a[Admin] Stall ${stallId} foreclosed.\n` +
    `§7Lots removed: §f${foreRes.value.lotsForeclosed} §7| Quarantined goods: §f${foreRes.value.quarantinedItemCount}.`
  );
}

/**
 * Audit Log & Quarantine Review Flow
 * CRITICAL RULE: Never APPROVE an unknown delivery just by pressing a button without core supported proof!
 */
async function handleAuditQuarantineFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<AdminPage|undefined> {
  if (!player.isValid) return;

  const form = new ActionFormData()
    .title("Audit Log & Quarantines")
    .body("§fSelect audit function:")
    .button("§eRecent Operations Log\n§7Inspect last 20 ledger operations", "textures/items/book_written")
    .button("§dQuarantined Incidents\n§7Review and resolve quarantined goods", "textures/blocks/chest_front")
    .button("§7Back to Admin", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined||!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator) return;
  if(res.selection===2)return 'home';

  if (res.selection === 0) {
    // Operations log
    const ops = platform.engine.getAuditLog(20);
    let logText = `§6Last ${ops.length} Operations:\n\n`;

    for (const op of ops) {
      logText +=
        `§7[${new Date(op.timestamp).toLocaleTimeString()}] §e${op.type} §f(${op.status})\n` +
        ` §7Actor: §7${op.initiatorAccountId} §7| Op: §7${op.opId}\n` +
        (op.failureReason ? ` §cError: ${op.failureReason}\n` : "");
    }

    const logForm = new MessageFormData()
      .title("Audit Operations Log")
      .body(logText)
      .button1("Back")
      .button2("Close");

    const lRes: MessageFormResponse = await logForm.show(player);
    return !lRes.canceled&&lRes.selection===0?'audit':undefined;
  } else if (res.selection === 1) {
    // Quarantined incidents review
    const ledger = platform.engine.getLedger();
    const pendingIncidents: QuarantineRecord[] = [];

    for (const q of ledger.recoveries.values()) {
      if (q.status === "BLOCKED") {
        pendingIncidents.push(q);
      }
    }

    if (pendingIncidents.length === 0) {
      const emptyForm = new MessageFormData()
        .title("Quarantine Review")
        .body("§aNo blocked incidents need manual review. Check diagnostics for other pending recovery entries.")
        .button1("Back")
        .button2("Close");

      const eRes: MessageFormResponse = await emptyForm.show(player);
      return !eRes.canceled&&eRes.selection===0?'audit':undefined;
    }

    const qForm = new ActionFormData()
      .title("Pending Quarantined Incidents")
      .body(`§eFound ${pendingIncidents.length} pending incident(s):\nSelect an incident to review proof:`);

    for (const q of pendingIncidents) {
      qForm.button(
        `§f${q.itemPreview.typeId} x${q.count}\n§7Owner: ${q.ownerAccountId}`,
        "textures/blocks/chest_front"
      );
    }

    const qRes: ActionFormResponse = await qForm.show(player);
    if (qRes.canceled || qRes.selection === undefined) return;

    const chosen = pendingIncidents[qRes.selection];
    if (!chosen) return;

    await reviewBlockedRecovery(player, platform, chosen.recoveryId);
    return 'audit';
  }
}
