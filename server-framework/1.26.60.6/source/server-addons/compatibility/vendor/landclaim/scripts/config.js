/******************************************************************************
* 🌍 NASAREMIX STUDIOS: ULTIMATE LAND CLAIM CONFIGURATION
* 
* Welcome to the core settings of your Land Claim ecosystem. Adjust these
* variables to perfectly tailor the protection mechanics to your server's needs!
* Read carefully before modifying to maintain peak server performance.
******************************************************************************
* DATA_KEY                 : The database key used to save and load all land claim data in the world. Change this if you ever want to perform a hard wipe of all current claims.
* DEFAULT_CLAIM_LIMIT      : The maximum number of active land claims a standard player is allowed to own.
* DEFAULT_MAX_CLAIM_SIZE_X : The maximum allowed width (X-axis) for a single land claim.
* DEFAULT_MAX_CLAIM_SIZE_Z : The maximum allowed length (Z-axis) for a single land claim.
* MIN_CLAIM_SIZE           : The minimum block size (X and Z) required to create a claim. (Essential for preventing 1x1 pillar spam and database bloat).
* ADMIN_TAG                : The in-game tag required to bypass claim limits, edit other players' claims, bypass block protections, and access the Master Admin UI.
* DEFAULT_CLAIM_TOOL       : The exact item identifier players use to click and set the physical corners (Point A and Point B) of a new claim.
* INSPECTOR_TOOL           : The item identifier used to hit a block and check who owns that specific land. Also triggers border particles!
* MENU_ITEMS               : A list of items that, when used/clicked, will instantly open the Land Claim UI Menu.
* SCRIPT_EVENT_ID          : The command ID used to open the menu via text/commands (e.g., /scriptevent nasa:claims). Perfect for NPC dialogue or command block integration!
* CLICK_DELAY_MS           : A cooldown timer (in milliseconds) to prevent accidental double-clicks/spam when using the claim or inspector tools.
* CLAIM_DEPTH_Y            : How far down (Y-axis) the protection extends. Set to -64 to ensure absolute bedrock-level protection from underground griefers.
* CLAIM_HEIGHT_Y           : How high up (Y-axis) the protection extends. Set to 320 for absolute sky-limit protection.
* AUTO_EXPIRE_DAYS         : The number of days a claim owner can be offline before their claims are automatically purged. (Set to 0 to disable. Keeps inactive Realms clean!)
* ENABLE_PVP_PROTECTION    : If set to true, players cannot deal or take PvP damage inside the borders of a claimed zone.
* BORDER_PARTICLE          : The visual particle effect spawned to highlight claim corners and boundaries when a player uses the inspector tool.
* PROTECTED_BLOCKS         : A predefined, bulletproof list of interactive blocks (chests, furnaces, doors, hoppers, buttons, etc.) that are strictly locked to non-members inside a claimed area.
******************************************************************************/


export const DATA_KEY = "landClaimData_v4_Final";
export const DEFAULT_CLAIM_LIMIT = 6;
export const MAX_PLAYER_CLAIM_SIZE = 64;
export const DEFAULT_MAX_CLAIM_SIZE_X = MAX_PLAYER_CLAIM_SIZE;
export const DEFAULT_MAX_CLAIM_SIZE_Z = MAX_PLAYER_CLAIM_SIZE;
export const ADMIN_TAG = "admin";

export const DEFAULT_CLAIM_TOOL = "minecraft:feather";
export const INSPECTOR_TOOL = "minecraft:blaze_rod";

export const MENU_ITEMS = new Set(["minecraft:compass", "minecraft:stick"]);
export const SCRIPT_EVENT_ID = "nasa:claims";
export const CLICK_DELAY_MS = 500;
export const CLAIM_DEPTH = 35;

export const SHOW_BORDER_PARTICLES_ON_ENTRY = true;
export const HEAL_IN_CLAIMS = true;
export const CLAIM_EXPIRY_DAYS = 30;
export const MAX_MEMBERS_PER_CLAIM = 15;

export const PROTECTED_BLOCKS = new Set([
    "minecraft:chest",
    "minecraft:trapped_chest",
    "minecraft:barrel",
    "minecraft:ender_chest",
    "minecraft:decorated_pot",
    "minecraft:chiseled_bookshelf",

    "minecraft:undyed_shulker_box",
    "minecraft:shulker_box",
    "minecraft:white_shulker_box",
    "minecraft:light_gray_shulker_box",
    "minecraft:gray_shulker_box",
    "minecraft:black_shulker_box",
    "minecraft:brown_shulker_box",
    "minecraft:red_shulker_box",
    "minecraft:orange_shulker_box",
    "minecraft:yellow_shulker_box",
    "minecraft:lime_shulker_box",
    "minecraft:green_shulker_box",
    "minecraft:cyan_shulker_box",
    "minecraft:light_blue_shulker_box",
    "minecraft:blue_shulker_box",
    "minecraft:purple_shulker_box",
    "minecraft:magenta_shulker_box",
    "minecraft:pink_shulker_box",

    "minecraft:furnace",
    "minecraft:blast_furnace",
    "minecraft:smoker",
    "minecraft:crafter",
    "minecraft:brewing_stand",
    "minecraft:enchanting_table",
    "minecraft:anvil",
    "minecraft:chipped_anvil",
    "minecraft:damaged_anvil",
    "minecraft:loom",
    "minecraft:cartography_table",
    "minecraft:fletching_table",
    "minecraft:grindstone",
    "minecraft:smithing_table",
    "minecraft:stonecutter",
    "minecraft:cauldron",
    "minecraft:composter",
    "minecraft:lectern",

    "minecraft:dispenser",
    "minecraft:dropper",
    "minecraft:hopper",
    "minecraft:lever",
    "minecraft:daylight_detector",
    "minecraft:repeater",
    "minecraft:unpowered_repeater",
    "minecraft:powered_repeater",
    "minecraft:comparator",
    "minecraft:unpowered_comparator",
    "minecraft:powered_comparator",

    "minecraft:beacon",
    "minecraft:bell",
    "minecraft:jukebox",
    "minecraft:campfire",
    "minecraft:soul_campfire",
    "minecraft:respawn_anchor"
]);


/*
╔═════════════════════════════════════════════════════════════════════════════╗
║                                                                             ║
║      Created by Nasa x Remix - Nasaremix studios                            ║
║                                                                             ║
║      CurseForge: https://curseforge.com/members/nasaremix/projects          ║
║      MCPEDL:     https://mcpedl.com/user/nasa-x-remix/                      ║
║      ModBay:     https://modbay.org/user/nasaxremix/                        ║
║      Discord:    https://discord.gg/6rjTGkRBzP                              ║
║      YouTube:    https://youtube.com/@Nasaremixstudios                      ║
║                                                                             ║
╚═════════════════════════════════════════════════════════════════════════════╝
*/
/*
 _______                                                 .__                   __            .___.__              
 \      \ _____    ___________    _______   ____   _____ |__|__  ___   _______/  |_ __ __  __| _/|__| ____  ______
 /   |   \\__  \  /  ___/\__  \   \_  __ \_/ __ \ /     \|  \  \/  /  /  ___/\   __\  |  \/ __ | |  |/  _ \/  ___/
/    |    \/ __ \_\___ \  / __ \_  |  | \/\  ___/|  Y Y  \  |>    <   \___ \  |  | |  |  / /_/ | |  (  <_> )___ \ 
\____|__  (____  /____  >(____  /  |__|    \___  >__|_|  /__/__/\_ \ /____  > |__| |____/\____ | |__|\____/____  >
        \/     \/     \/      \/               \/      \/         \/      \/                  \/               \/ 
*/