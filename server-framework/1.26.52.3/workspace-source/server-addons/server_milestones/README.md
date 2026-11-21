# Server Milestones Pack (`Server_Milestones.mcpack`)

Custom companion advancement pack for the 20-Player Bedrock Dedicated Server. Implements the **Signature 7** custom milestones specified in [`SERVER_SETUP_GUIDE.md`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/SERVER_SETUP_GUIDE.md).

---

## The Signature 7 Milestones

| # | Milestone Name | Frame Type | In-Game Trigger | Coordinate / Logic |
|---|---|---|---|---|
| **1** | **"Welcome to the SMP"** | `task` | Join the world & step into starter town | Radius $\le 64\text{m}$ of $(C_X, C_Z)$ |
| **2** | **"Loud & Clear"** | `task` | Successfully link to VCMC proximity voice chat | ScriptEvent: `/vcmc:verify` |
| **3** | **"Night Owl"** | `task` | Sleep in a bed under 25% sleep rule | Event: Interacting with bed block |
| **4** | **"Staking Your Claim"** | `goal` | Place and sleep in bed outside starter town | Overworld distance $> 200\text{m}$ from $(C_X, C_Z)$ |
| **5** | **"Edge of the Known World"** | `challenge` | Discover & approach the 2048x2048 border | $|X - C_X| \ge 1014$ or $|Z - C_Z| \ge 1014$ |
| **6** | **"Bounced Back"** | `task` | Get safely repelled by the world border wall | ScriptEvent: `worldborder:action:teleport` |
| **7** | **"Nether Frontier"** | `challenge` | Reach outer edge of 1024x1024 Nether border | Nether distance $\ge 504\text{m}$ from center |

---

## Installation

### For Local Testing (Minecraft Bedrock Client)
Double-click [`Server_Milestones.mcpack`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/server_milestones/Server_Milestones.mcpack). Minecraft Bedrock will open and import it automatically into your behavior packs list.

### For Bedrock Dedicated Server (BDS)
Copy the folder `server_milestones_bp/` directly into your BDS directory:
```text
bedrock_server/behavior_packs/server_milestones_bp/
```
Then add its UUID (`d7b93817-8cc1-4fb1-8b8d-9fb9ae241249`) to `worlds/world/world_behavior_packs.json`.

---

## In-Game Commands

* **`!milestones`** (or `!advancements`): Opens the interactive UI Form showing all 7 milestones, your completion percentage, and descriptions.
* **`!milestone setcenter <x> <z>`** *(Operator only)*: Dynamically sets or updates the central town coordinates $(C_X, C_Z)$ in real time without restarting the server.

