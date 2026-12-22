# Central Town iMac server hosting guide

Compiled December 9, 2026 from the notes texted Monday, December 7 through
Wednesday, December 9, checked against this repository.

**Target machine:** the 27-inch iMac that will host the server: 8 cores /
16 threads, **16 GB RAM**, **500 GB SSD**, Intel. This is not the iMac Pro
the current test server and this repository run on.

**Included:**
- the performance advice (Dec 7–8)
- the macOS checklist and VMware/Ubuntu master guide (Dec 8)
- the Google comparison screenshot (Dec 7)
- the Bedrock 26.70 pack audit (Dec 9)
- the ChatGPT benchmark plan (Dec 9, pasted in), in section 10

**Not included:** `Data-C8-Review.html` (Dec 7), which is not about the
server.

Sections marked **Central Town note** correct or adapt the texted steps. Do
not follow the original guide verbatim: it was written for a generic,
pack-free Bedrock server.

---

## 0. Read first: where the generic guide conflicts with this server

| Texted guide says | What Central Town actually needs |
|---|---|
| Download the latest Bedrock server from minecraft.net | The latest download is now **1.26.70**. Four of the six behavior packs break on it until they are ported (section 7). Use the **pinned 1.26.60.6 / Build 58** server tree, or a qualified 26.70 candidate. |
| Install stock `bedrock_server` | Build 58 runs on **Endstone 0.11.15**. No Endstone release supporting 26.70 has been verified yet. Stock BDS is the fallback engine. |
| Fresh `server.properties` with `level-name=Bedrock level` | Copy the Build 58 server tree. It contains the world **Central Town Device Test**, its 14 packs and world pack lists, `allowlist.json`, and `config/default/permissions.json`, which holds VCMC's `@minecraft/server-net` grant. Edit only the specific settings listed in section 5. |
| Port-forward 19132/19133 on your home router | Port forwarding is the plan, but the server uses **NetherNet**, which needs **TCP 19144 + UDP 19134–19143** (or switch to RakNet for 19132/19133). Keep the allowlist on, since the server becomes reachable from the whole internet. See section 4. |
| Backup script that sleeps 5 s after `save hold`, then zips | Not crash-safe. Bedrock requires waiting for `save query` and truncating the copied files to the lengths it reports. The script also skips the packs and permissions you need to restore. Use the corrected script in section 6. |
| Ethernet tuning | Only applies if the server iMac is actually wired. Use Ethernet, not Wi-Fi. The current test-server iMac Pro was on Wi-Fi when checked. |
| VM with 6 cores / 10 GB RAM | Right for the 8-core / 16 GB target. It leaves macOS about 6 GB, so watch host memory pressure (`memory_pressure`, swap). Don't run Docker Desktop alongside the VM. Keep the vCPU count fixed between benchmarks so results compare. |

---

## 1. Why move off Docker Desktop (Dec 7–8 notes)

**Networking (not measured yet).**
- The benchmarks used `--network none`, with the bots inside the container.
- Real players go through Docker Desktop's networking on macOS, which uses a
  lot of CPU for UDP traffic.
- During one benchmark, `com.docker.backend` was already at about 100%.
- So the live server pays a cost the benchmark never sees, and only a native
  Linux host removes it.

**Storage.** Keep the live world on a disk inside the Linux VM, not a bind
mount from macOS.
- File access through a macOS bind mount is slow.
- Autosave and chunk saves will be hitting it.
- The benchmark turns autosave off, so this is another live cost it doesn't
  capture.

Inside an Ubuntu VM, the world lives on the VM's own ext4 disk, so both
costs go away.

**What isn't worth doing:**
- more tuning of Docker flags
- cpuset pinning on a Mac (it can't pin to physical cores through the VM)
- switching to a different server framework

Endstone with mimalloc is already the fast option for a stock-binary server.

**Google comparison (screenshot, Dec 7).** Google's AI answer ranked the
setups by share of native speed:

| Setup | Overall share of native speed | CPU (main tick loop) | Disk speed |
|---|---|---|---|
| Headless Ubuntu VM, VMware Fusion Pro, bridged | ~88–95% | ~95–98% | ~85–90% |
| Docker + OrbStack | ~82–88% | ~92–96% | ~70–80% |
| Docker + Colima (vz + VirtioFS) | ~72–80% | ~90–95% | ~55–65% |
| Docker Desktop (current) | ~55–68% | ~85–92% | ~35–50% |

These are AI estimates, not measurements. Treat them as the ordering to
test, and measure with your own benchmark (section 8).

---

## 2. Phase 1: make macOS a quiet host

Do this once, so macOS stays idle and never throttles the server.

1. **Sleep and power.** In System Settings → Energy (or Lock Screen /
   Displays → Advanced, depending on macOS version):
   - Turn display off after: 10 minutes. The display can sleep; the Mac must
     not.
   - Turn **on** Prevent automatic sleeping when the display is off.
   - Turn **off** Put hard disks to sleep when possible.
   - Turn **off** Wake for network access.
   - Turn **on** Start up automatically after a power failure.
2. **Network.** Plug in Ethernet first (see section 0). Then go to System
   Settings → Network → Ethernet → Details → Hardware:
   - Configure: Manually
   - Speed: 1000baseT
   - Duplex: full-duplex (not energy-efficient-ethernet)
   - MTU: Standard (1500)
3. **Updates.** System Settings → General → Software Update → (i) next to
   Automatic Updates:
   - Turn off: Download new updates when available.
   - Turn off: Install macOS updates.
   - Turn off: Install application updates from the App Store.
   - Install Security Responses can stay on, or update manually during
     maintenance windows.
4. **Time Machine.** System Settings → General → Time Machine → set backup
   frequency to Manually, or remove the backup drive if it's unused.
5. **Spotlight.** System Settings → Siri & Spotlight → Search Privacy (or
   Spotlight Privacy) → **+** → add `~/Virtual Machines`, or all of
   Macintosh HD. If Spotlight indexes the 100 GB `.vmdk` while players are
   online, it causes lag spikes.
6. **iCloud.** System Settings → [your name] → iCloud: turn off iCloud Drive
   and Photos. Or sign out of the Apple ID entirely on a dedicated server
   Mac, so Messages, Mail, FaceTime and iCloud never sync in the background.
7. **App Nap.** Disable it system-wide in Terminal, then restart:

   ```sh
   defaults write NSGlobalDomain NSAppSleepDisabled -bool YES
   ```
8. **Login items.** System Settings → General → Login Items & Extensions:
   - Remove anything not needed at boot (Chrome, Spotify, Dropbox, Steam…).
   - Add **VMware Fusion** under Open at Login.
   - Before a play session, quit Safari, Music, Mail and Activity Monitor, and
     leave only Fusion running.

   **Central Town note:** quit **Docker Desktop** once the server has moved
   into the VM, since it is the cost you're removing.

---

## 3. Phase 2: create and tune the VM (VMware Fusion Pro)

1. **Download Ubuntu Server 24.04 LTS** (64-bit PC / AMD64) from ubuntu.com.
   If 26.04 is shown first, look under Alternative downloads.
2. **Create the VM.** In Fusion: File → New → drag in the `.iso` → Linux →
   Ubuntu 64-bit → **Customize Settings** before the first boot.
3. **Hardware:**
   - Processors & Memory: **6 vCPUs, 10240 MB (10 GB)**. That leaves about
     6 GB for macOS on the 16 GB target (section 0).
   - Network Adapter: **Bridged (Ethernet)**.
   - Hard Disk: 100 GB. Under Advanced, use bus type NVMe or SCSI.
   - Remove the Sound Card, Printer, and USB & Bluetooth controllers.
4. **Edit the `.vmx` file:**
   - Open it: VM Library → hold ⌥ → Show in Finder → right-click the
     `.vmwarevm` bundle → Show Package Contents → open the `.vmx` in
     TextEdit.
   - Set or add the network adapter type:

     ```text
     ethernet0.virtualDev = "vmxnet3"
     ```
   - Paste these memory-locking lines at the bottom, then save:

     ```text
     MemTrimRate = "0"
     sched.mem.pshare.enable = "FALSE"
     prefvmx.minVmMemPct = "100"
     ```
5. **Autostart.** Fusion → Settings → Startup (or General): start this VM
   automatically when Fusion opens.

---

## 4. Phase 3: install Ubuntu and set up networking

1. **Install Ubuntu.** Boot the VM, accept the default disk layout and create
   your user. Check **[X] Install OpenSSH server**. Reboot and eject the ISO
   if prompted.
2. **Find the VM's address.** Run `ip a`. In the router, give that address a
   **DHCP reservation** so it never changes.
3. **SSH in from macOS** for easier copy and paste:
   `ssh YOUR_USERNAME@YOUR_VM_IP`.
4. **UDP buffers.** Run these once:

   ```sh
   echo "net.core.rmem_max=16777216" | sudo tee -a /etc/sysctl.conf
   echo "net.core.wmem_max=16777216" | sudo tee -a /etc/sysctl.conf
   sudo sysctl -p
   ```
5. **Check for CGNAT first.** Port forwarding only works if your router has
   a real public IP.
   - Compare the WAN IP on the router's status page with the address
     shown at whatismyip.com.
   - If they differ, or the WAN IP starts with `100.64`–`100.127`, `10.`
     or `192.168.`, your ISP uses carrier-grade NAT, and forwarding can't
     reach you.
   - This is common with T-Mobile/Verizon home internet and Starlink. Ask
     the ISP for a public IP before going further.
6. **Router port forwarding.** Your server uses Mojang's **NetherNet**
   transport (`transport=nethernet` in `server.properties`). That needs one
   TCP port plus a UDP range, not only UDP 19132. On the router, forward
   both to the VM's reserved IP:

   | Protocol | External port | To VM port | Used for |
   |---|---|---|---|
   | TCP | 19144 | 19144 | Connection setup (`server-port`) |
   | UDP | 19134–19143 | 19134–19143 | Game traffic (`server-udp-ports`) |

   Set the matching lines in `server.properties`:

   ```properties
   transport=nethernet
   server-port=19144
   server-udp-ports=19134-19143
   ```

   - **If outside players can't connect,** add your public IP in front:
     `server-udp-ports=YOUR_PUBLIC_IP:19134-19143:19134-19143`. This field
     only accepts an IP address, not a hostname, so you'd have to update it
     whenever your ISP changes your IP.
   - **Simpler alternative:** `transport=raknet` and forward only **UDP
     19132** (plus **UDP 19133** for IPv6). This is the classic setup most
     hosting guides describe. Your packs and devices have only been tested
     on NetherNet, so test whichever you choose.
   - **Players on your home Wi-Fi** should join with the VM's local IP;
     many routers don't loop public-IP traffic back inside.
   - **Never forward SSH (port 22).**
   - **Give players a name, not your IP:** set up dynamic DNS on the router
     (most have it built in) or with a free DDNS service. Players then use
     that name, and it follows IP changes.
7. **Firewall.** Allow the game ports from anywhere, and SSH from your home
   network only:

   ```sh
   sudo ufw default deny incoming
   sudo ufw allow from "${ADMIN_LAN_CIDR:?Set the trusted admin network}" to any port 22 proto tcp   # use your LAN's range
   sudo ufw allow 19144/tcp
   sudo ufw allow 19134:19143/udp
   # RakNet instead: sudo ufw allow 19132/udp && sudo ufw allow 19133/udp
   sudo ufw enable
   ```

   With Option A (Docker), ports Docker publishes skip `ufw`, so the router
   forwarding is what limits exposure. Forward only the game ports.
8. **Lock down a public server.**
   - Keep `online-mode=true` and `allow-list=true`, so only Xbox accounts
     you add can join. Add players from the console with
     `allowlist add <gamertag>`.
   - Use an SSH key and turn off SSH password login: set
     `PasswordAuthentication no` in `/etc/ssh/sshd_config`, then
     `sudo systemctl restart ssh`.
   - Leave Ubuntu's automatic security updates (`unattended-upgrades`) on.
9. **Test from outside.** Turn off Wi-Fi on a phone and join over cellular
   data using the DDNS name. Check that packs download and that you can
   move around before inviting anyone.

---

## 5. Phase 4: put Central Town on the VM

1. **Base packages.**

   ```sh
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y unzip curl libcurl4 tmux zip rsync
   ```
2. **Choose an engine.**
   - **Option A (recommended): your existing runner image, on Docker Engine
     inside the VM.**
     - Install Docker Engine (not Docker Desktop).
     - `docker load` the Build 58 runner image
       (`central-town-spread50-runner:0.11.15`).
     - Follow [BUILD58-REPRODUCTION.md](central-town-device-findings/BUILD58-REPRODUCTION.md)
       with the server tree on the VM's own disk.

     This keeps Endstone, mimalloc and the exact pinned environment, and
     removes Docker Desktop's networking and file-sharing costs. Linux bind
     mounts on ext4 run at native speed, so the "use a Docker volume" advice
     only applied to macOS.
   - **Option B: stock BDS directly,** as the texted guide does. Use the
     Build 58 **stock BDS** tree from the private archive, not a fresh
     download.
3. **Copy the server.** Copy the whole Build 58 server tree from the private
   transfer archive to `~/bedrock`: binary, world, `behavior_packs`,
   `resource_packs`, `config/`, `allowlist.json`, `permissions.json`. For
   Endstone, write `26.60` to `version.txt` before the first start.

   Never open a world that a 26.70 server has written with the 26.60 server.
4. **Settings.** `server.properties` already holds the correct world, packs
   and authentication settings, so change only what you're testing. The
   texted guide suggested:

   ```properties
   max-players=30
   view-distance=10
   tick-distance=4
   max-threads=6
   compression-threshold=256
   ```

   Use these values instead:

   ```properties
   max-players=30
   view-distance=8
   tick-distance=4
   max-threads=6
   ```

   - **View distance 8** is the setting you chose on December 6 (Build
     57+18). It's also what all the Build 58 benchmarks ran at. The current
     test server still says 10; change it.
   - `max-threads=6` matches the VM's 6 vCPUs.
   - Leave `compression-threshold` at its current value (`1`) until it's
     tested (section 8).
   - Keep `level-name=Central Town Device Test`, `online-mode=true`,
     `allow-list=true` and `texturepack-required=true`.
   - The network lines (`transport`, `server-port`, `server-udp-ports`) are
     in section 4.
5. **Auto-start with tmux + systemd.** Running the server inside tmux under
   systemd gives automatic crash restarts and a live console for `stop`,
   `op` and the backup's `save hold`. Create
   `/etc/systemd/system/bedrock.service`, replacing `YOUR_USERNAME`:

   ```ini
   [Unit]
   Description=Central Town Bedrock Server
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=forking
   User=YOUR_USERNAME
   WorkingDirectory=/home/YOUR_USERNAME/bedrock
   # Option B (stock BDS):
   ExecStart=/usr/bin/tmux new-session -d -s bedrock 'LD_LIBRARY_PATH=. ./bedrock_server'
   # Option A (Endstone container): use instead, with your container name:
   # ExecStart=/usr/bin/tmux new-session -d -s bedrock 'docker start -ai central-town'
   ExecStop=/usr/bin/tmux send-keys -t bedrock "stop" C-m
   ExecStop=/bin/bash -c 'for i in $(seq 1 60); do tmux has-session -t bedrock 2>/dev/null || exit 0; sleep 1; done'
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

   The texted guide used a fixed `sleep 10` after `stop`. The loop above
   waits up to 60 seconds for the server to exit, so a large world finishes
   saving.

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now bedrock
   ```

   To open the console, run `tmux attach -t bedrock`. To leave it running,
   press Ctrl+B then D.

---

## 6. Phase 5: crash-safe backups (corrected)

The texted script ran `save hold`, slept 5 seconds and zipped the world.
Bedrock may still be writing when the sleep ends. The documented procedure
is:
1. Run `save hold`.
2. Repeat `save query` until it reports the files are ready, along with each
   file's valid length.
3. Copy the world, then truncate each copied file to that length.
4. Run `save resume`.

This version also saves the packs and configuration needed to restore.

`~/backup_bedrock.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
SERVER_DIR="$HOME/bedrock"
BACKUP_DIR="$HOME/backups"
WORLD="Central Town Device Test"
STAMP=$(date +%F_%H-%M-%S)
STAGE=$(mktemp -d)
mkdir -p "$BACKUP_DIR"

send() { tmux send-keys -t bedrock "$1" C-m; }
cleanup() { send "save resume"; rm -rf "$STAGE"; }
trap cleanup EXIT

tmux clear-history -t bedrock          # so an old "ready" line can't be matched
send "say Starting world backup..."
send "save hold"

LIST=""
for _ in $(seq 1 60); do
  sleep 2
  send "save query"
  sleep 1
  LIST=$(tmux capture-pane -p -J -t bedrock -S -500 \
         | grep -A1 'Files are now ready to be copied' | tail -n1 || true)
  [[ -n "$LIST" && "$LIST" != *"ready to be copied"* ]] && break
  LIST=""
done
[[ -n "$LIST" ]] || { echo "save query never reported ready" >&2; exit 1; }

mkdir -p "$STAGE/worlds"
cp -a "$SERVER_DIR/worlds/$WORLD" "$STAGE/worlds/"
IFS=',' read -ra ENTRIES <<< "$LIST"
for e in "${ENTRIES[@]}"; do
  e="${e# }"; path="${e%:*}"; len="${e##*:}"
  truncate -s "$len" "$STAGE/worlds/$path"
done

send "save resume"
send "say Backup complete."

cd "$SERVER_DIR"
cp -a server.properties allowlist.json permissions.json config behavior_packs resource_packs "$STAGE/" 2>/dev/null || true
tar -C "$STAGE" -czf "$BACKUP_DIR/central_town_$STAMP.tar.gz" .
find "$BACKUP_DIR" -name 'central_town_*.tar.gz' -type f -mtime +7 -delete
```

```sh
chmod +x ~/backup_bedrock.sh
~/backup_bedrock.sh && ls -lh ~/backups
```

**Test on a copy before trusting it:**
- Restore one backup into a scratch server and confirm it boots.
- Check balances, claims and graves.
- Confirm the file-list line parses: world paths contain spaces, and the
  script splits entries on commas.

Then schedule it with `crontab -e`:

```cron
# daily at 4:00 AM
0 4 * * * /home/YOUR_USERNAME/backup_bedrock.sh >> /home/YOUR_USERNAME/backups/backup.log 2>&1
# or every 6 hours instead:
# 0 */6 * * * /home/YOUR_USERNAME/backup_bedrock.sh >> /home/YOUR_USERNAME/backups/backup.log 2>&1
```

Seven days of local backups on the same disk protect against corruption,
not against losing the VM. Copy them off the iMac periodically.

**Hands-free recovery:**
1. After a power cut, the iMac starts automatically.
2. Fusion opens at login and starts the VM.
3. systemd starts the server, and cron keeps taking backups.

---

## 7. Bedrock 26.70 (released December 8): pack status

Summary of
[BUILD58-BEDROCK-26.70-PACK-AUDIT.md](central-town-device-findings/BUILD58-BEDROCK-26.70-PACK-AUDIT.md)
(texted Dec 9, identical to the repo copy).

**Background:**
- 26.70 makes `@minecraft/server` **2.12.0** stable and adds **2.13.0-beta**.
- It makes `server-ui` **2.4.0** stable and adds **2.5.0-beta**.
- A beta API version only exists on the game version it shipped with.
- The target server is BDS **1.26.70.3**.

| Behavior pack | Requests | On 26.70 | Port |
|---|---|---|---|
| Gravestones | server 2.10.0, UI 2.2.0 | Loads (stable) | Bank-death path uses `isSolid`, which stable lacks; test it |
| VCMC Server | server 2.12.0-beta, server-net `beta` | **Breaks** | Try stable server 2.12.0; server-net stays beta-only |
| Land Claim | server 2.12.0-beta, UI 2.4.0-beta | **Breaks** | Needs beta (`beforeEvents.playerPlaceBlock`) |
| WorldBorder | server 2.12.0-beta, UI 2.2.0 | **Breaks** | Needs beta; a clean boot can hide lost enforcement |
| Economy | server 2.12.0-beta, UI 2.4.0-beta, GameTest 1.0.0-beta | **Breaks** | Typechecks clean on 2.13.0-beta / 2.5.0-beta; 31 errors on all-stable |
| Advancements | server 2.10.0, UI 2.2.0 | Loads (stable) | Test progress, book and lectern |

**Also in the audit:**
- All 8 resource packs can be tested as-is.
- The main client risk is that three packs override the same HUD file.
- 26.70 clamps container writes to each item's maximum stack size. Check
  auction and grave restores, and the 32-pearl reward.
- **Endstone:** the latest release, 0.11.16, names 1.26.65, so 26.70
  support is unverified. Qualify stock BDS first.

**Plan (needs approval before implementation):**
1. Freeze inputs and boot a blank 26.70 server.
2. Port the four script packs.
3. Assemble the 6-behavior-pack + 8-resource-pack stack.
4. Run behavior and save acceptance on a copy.
5. Test devices and performance.
6. Promote with a full backup, or restore the entire 26.60 set.

Devices that auto-update to 26.70 can't join the 26.60 server in the
meantime.

---

## 8. Performance tuning order (Dec 7–8 notes)

1. **Benchmark once with real settings** (`csg=true`) to learn the actual
   headroom.
2. **Try `compression-threshold=256`.** The current `compression-threshold=1`
   compresses every packet, even tiny ones. Raising it to about 256, or
   testing `compression-algorithm=snappy`, trades some bandwidth for CPU.
   Players now connect over your home internet, so check that your
   **upload** speed still has room with 30 players before keeping it.
3. **Test with real-player networking,** not just in-container bots. This is
   where Docker Desktop's UDP cost shows up.
4. **Allocator (one test).** Endstone already uses mimalloc. Large OS pages
   (`MIMALLOC_ALLOW_LARGE_OS_PAGES=1`, plus transparent huge pages in the VM)
   sometimes save a few more percent on memory-heavy BDS, at the cost of
   more RAM.
5. **If TPS is still tight,** the next step is better hardware, not more
   tuning.

**No map pre-generation.** Don't use Chunkize or any other pre-generation
plugin. View distance 8 keeps chunk-generation load down instead.

For each test, compare against the recorded baselines:
- Build 58 stock: 18.03 TPS, 55.42 main-thread CPU ms per tick.
- Endstone: 19.23 TPS.

Use the same workload: 50 spread bots, view 8, simulation 4, 75 steady
seconds, and the same CPU assignment.

---

## 9. Migration checklist

1. **Back up first.** Stop the current Docker server cleanly (`stop`, then
   wait for exit). Take a full backup of world, packs and config, and keep
   it.
2. Do sections 2–4.
3. In section 5, copy the Build 58 tree (or the latest played save plus its
   matching packs) into the VM.
4. Boot it and confirm:
   - all six behavior packs' scripts start
   - Economy health is OK
   - a signed-in phone on **cellular data** joins through the DDNS name and
     downloads the packs (section 4)
   - VCMC two-way audio works
5. Run section 6's backup once and test a restore.
6. Benchmark (section 8) against the Docker Desktop numbers.
7. Only then retire Docker Desktop. Keep the old setup stopped, not deleted,
   until the VM has run cleanly for a while.

---

## 10. Platform benchmark plan (ChatGPT chat, Dec 9)

**Goal:** measure which hosting setup gives the best performance, network
quality, resource use and remote manageability for Central Town, without
removing macOS or repartitioning. VMware Fusion Pro is the leading
candidate, not the assumed winner. Five questions:
1. Which setup holds the highest, steadiest TPS with 30 players and all
   add-ons?
2. Which has the lowest network latency, jitter and packet loss?
3. Which uses the least CPU, RAM and disk?
4. Which is most reliable unattended?
5. Which is easiest for Codex to manage remotely?

> **Machine:** the plan is sized for the target server: a 27-inch iMac with
> 8 cores / 16 threads, 16 GB RAM and a 500 GB SSD.
> - **Memory is the tight resource.** A 10 GB guest leaves macOS about
>   6 GB, so record memory pressure and swap in every run.
> - **Disk.** On 500 GB, each VM image takes 60–100 GB, so check free space
>   before creating several, and delete finished candidates' images.

### 10.1 Setups to compare

| ID | Platform | Network | Priority |
|---|---|---|---|
| S0 | Native macOS | Physical Ethernet | Network baseline only (no macOS BDS binary exists) |
| S1 | VMware Fusion Pro | Bridged Ethernet | High |
| S2 | VMware Fusion Pro | NAT | Control |
| S3 | Docker Desktop | Published ports | High (**current setup**) |
| S4 | Docker Desktop | Host networking | High |
| S5 | Colima + Docker | Bridged Ethernet | High |
| S6 | Colima + Docker | Shared networking | Control |
| S7 | Parallels Desktop | Bridged | Optional |
| S8 | UTM (hardware virtualization) | Bridged | Optional |

- Start with **VMware, Docker Desktop and Colima**. Add Parallels/UTM only
  if those disappoint.
- Exclude dual-boot Linux, because Codex needs to manage the server
  remotely.
- **Only one virtualization environment may run at a time.**
- Docker Desktop and Colima use their own Linux VMs and kernels. Record
  those differences.

### 10.2 Standard configuration for every setup

| Parameter | Plan | Central Town note |
|---|---|---|
| vCPUs / guest RAM | 6 / 10 GB | Leaves macOS about 6 GB; record memory pressure and swap |
| Guest OS | Ubuntu Server 24.04 LTS, x86-64 | — |
| Virtual disk | 60 GB thin | — |
| Graphics acceleration | Off where possible | — |
| Network | Wired Ethernet | Confirm the server iMac is wired, not on Wi-Fi |
| Server | Identical pinned Endstone/BDS | Build 58: Endstone 0.11.15 / BDS 1.26.60.6 |
| World and add-ons | Identical snapshot, identical versions | Build 58 world + 14 packs |
| Max players / view / simulation | 30 / 12 / 4 | Use **30 / 8 / 4**. View distance 8 is your chosen setting and matches all Build 58 benchmarks |
| Repetitions | ≥3 per setup, rotate the order | — |
| Codex | Runs on macOS in every setup | — |

### 10.3 Order of work

1. Hardware inventory.
2. Native network baseline.
3. CPU, memory and disk benchmarks plus idle overhead.
4. Network benchmarks, from a real client.
5. Minecraft load benchmarks.
6. Reliability and Codex tests.
7. CPU/RAM tuning of the winners.
8. Comparative report.

### 10.4 Part A: system benchmarks (inside each Linux environment)

```sh
sudo apt install -y sysbench fio stress-ng iperf3 sysstat htop
# For Docker setups, build a benchmark image with the same tool versions.

# CPU
sysbench cpu --threads=1 --cpu-max-prime=20000 --time=60 run   # single-thread: matters most for the tick loop
sysbench cpu --threads=6 --cpu-max-prime=20000 --time=60 run
stress-ng --cpu 6 --timeout 600s --metrics-brief                # sustained / throttling

# Memory (repeat with 6 threads and --memory-oper=read)
sysbench memory --threads=1 --memory-block-size=1M --memory-total-size=100G --memory-oper=write run
free -h; vmstat 1                                               # in the guest
memory_pressure; vm_stat; sysctl vm.swapusage                   # on macOS

# Disk: a dedicated test file only, never the disk device or the world files
fio --name=random-mixed --filename=benchmark-test.dat --size=2G \
    --rw=randrw --rwmixread=70 --bs=4k --ioengine=libaio --iodepth=1 \
    --direct=1 --runtime=60 --time_based --group_reporting --output-format=json
```

**What to record:**
- **CPU:** events/sec at 1 and 6 threads, utilization, temperature, clock
  drop and host overhead.
- **Memory:** peak use, throughput, idle overhead, host pressure and swap.
- **Disk:** fio runs for sequential read and write (1 MB), random read and
  write (4 KB), mixed random (4 KB) and synchronous writes (4 KB).

Use Linux Docker volumes for Docker and Colima, and the ext4 virtual disk
for VMware. Never use macOS shared folders in the main comparison.

### 10.5 Part B: network benchmarks

A **second computer** on the same router or switch is required. Keep the
same cables, switch and client throughout.

```sh
brew install iperf3            # macOS client/host
iperf3 -s -p 5201              # on the setup under test (publish TCP+UDP 5201 for Docker)
SERVER_IP="${SERVER_IP:?Set the test server address}"         # replace per setup

iperf3 -c "$SERVER_IP" -t 30            # TCP client→server
iperf3 -c "$SERVER_IP" -t 30 -R         # TCP server→client
iperf3 -c "$SERVER_IP" -t 30 -P 4       # 4 streams
iperf3 -c "$SERVER_IP" -t 30 -P 4 -R
for RATE in 1M 10M 50M 100M; do
  iperf3 -c "$SERVER_IP" -u -b "$RATE" -l 1200 -t 30
  iperf3 -c "$SERVER_IP" -u -b "$RATE" -l 1200 -t 30 -R
done
iperf3 -c "$SERVER_IP" -u -b 10M -l 128 -t 30   # small packets
ping -c 1000 "$SERVER_IP"
```

**Run conditions:**
- Add `-J` for JSON output and repeat each test 3 times.
- Also run ping and iperf3 together, to measure latency under load.
- Include a real Bedrock client login and play session.
- Where containers don't answer ping, use a UDP echo test and real Bedrock
  measurements.

**Targets (reference values, not Minecraft requirements):**
- LAN latency ≤1 ms
- UDP jitter ≤1 ms
- 0% loss at expected load
- 900+ Mbps TCP on gigabit

Steady UDP delivery and low tail latency matter more than TCP throughput.

**Internet test.** Test the finalists from an outside network: access,
latency, stability, simultaneous joins, upload bandwidth, and idle versus
loaded.

> **Central Town note:** the plan tests public UDP 19132. With NetherNet,
> test the ports you actually forward instead: TCP 19144 and UDP
> 19134–19143. Never leave a public iperf3 port open; remove any temporary
> forwarding rule afterwards.

### 10.6 Part C: Minecraft load benchmarks

The plan suggests **Endstone bedrock-bench** with headless bots, ideally run
from the second computer.

> **Central Town note:** you already have a qualified harness: the Build 58
> 50-spread-bot workload, with recorded baselines of 18.03 TPS / 55.42 ms
> (stock) and 19.23 TPS (Endstone). Reuse it so the new results compare
> with the old ones, and record any differences from bedrock-bench.

**Player stages.** Keep the same bot behavior and arrival schedule, and
reset the world between repeats.

| Stage | Players | Duration |
|---|---|---|
| Idle | 0 | 5 min |
| Light | 5 | 5 min |
| Moderate | 10 | 10 min |
| Medium-heavy | 20 | 10 min |
| **Target** | **30** | **30 min** |
| Stress | 40 | 10 min |
| Max capacity | 50 | 10 min |

**Scenarios to cover:**
- idle players
- players grouped together
- players spread out
- new-world exploration (chunk generation)
- exploring already-generated areas (no pre-generation plugin)
- mob-heavy activity
- combat
- redstone and farms
- simultaneous joins
- autosave tick spikes

Run each **both on a clean Endstone install and with all production
add-ons**, which separates platform cost from add-on cost.

**Metrics.** The plan uses Spark (`/spark tps`, `/spark health show`). Spark
0.6.3 runs only on Endstone, so stock BDS runs need a different measure.

| Metric | Target |
|---|---|
| Average / minimum TPS | 20 / as close to 20 as possible |
| Median MSPT | < 30 ms |
| p95 MSPT | < 50 ms (the 20-TPS budget) |
| p99 MSPT | As low as possible |
| Crashes / unexpected disconnects | 0 |
| Max sustainable players | ≥ 30 |

**Reading MSPT** (milliseconds per tick): about 10 is excellent, 25 good,
45 near capacity, 65 overloaded and 100 severely overloaded. MSPT is the
deciding number: two setups can both hold 20 TPS while one has far more
headroom.

### 10.7 Part D: reliability and Codex management

**Soak test.** Run the top 2–3 setups for 24 hours, then the winner for
72 hours under representative load. Log temperature, memory pressure,
TPS/MSPT, packet loss, disk use and availability.

**Failure tests.** Use **disposable copies only**, never the live world.

| Event | Expected behavior |
|---|---|
| Server process crashes | Restarts automatically |
| Linux guest restarts | Server starts automatically |
| macOS restarts | Environment and server start automatically |
| Ethernet unplugged and replugged | Connectivity returns |
| Codex disconnects | Server keeps running |
| Backup under load | No big tick spikes |
| Backup restore | World data restored correctly |
| Long idle | No sleep |
| Sustained high load | No severe throttling |

**Codex task checklist** (same for every setup):
1. Start and stop the server.
2. Install or update an Endstone plugin.
3. Read the logs.
4. Get CPU, RAM and TPS figures.
5. Edit `server.properties`.
6. Diagnose a simulated network fault.
7. Create and restore a backup.
8. Recover from a simulated crash.
9. Restart the virtualization environment.
10. Manage the server remotely from an iPhone.
11. Confirm the server starts after a reboot.
12. Generate a performance report.

For each task, measure success rate, time taken, manual steps, permission
prompts and remote reliability, and whether it works without a GUI. Give
Codex narrowly scoped permissions. Crash recovery must come from
systemd or container restart policies, not Codex.

### 10.8 Part E: CPU/RAM sweep (top two setups, 30-player workload)

| Config | vCPUs | Guest RAM | Left for macOS* |
|---|---|---|---|
| C1 | 4 | 8 GB | 8 GB |
| C2 | 4 | 10 GB | 6 GB |
| C3 | 6 | 8 GB | 8 GB |
| C4 | 6 | 10 GB | 6 GB |
| C5 | 8 | 8 GB | 8 GB |
| C6 | 8 | 10 GB | 6 GB |
| C7 | 8 | 12 GB | 4 GB |

\*Before virtualization overhead. Try C7 only if macOS still has memory
headroom.

The plan recommends starting at 6 vCPUs / 10 GB (C4), subject to measured
memory pressure. Pick the lowest sustained MSPT without significant host
memory pressure. Extra vCPUs
mostly help chunk generation and networking threads, because the tick loop
is single-threaded. vCPUs are scheduling slots, not reserved cores.

### 10.9 Part F: scoring and report

**Weights:**

| Area | Weight |
|---|---|
| Minecraft performance | 35% |
| Network | 30% |
| Reliability | 15% |
| Codex manageability | 15% |
| Resource efficiency | 5% |

**Disqualify a setup** for any of these, regardless of score:
- it can't hold 30 players
- it crashes repeatedly
- it has unacceptable packet loss
- it fails the essential Codex tasks

**Report every metric** with these, for VMware, Docker, Colima and any
optional setups:
- the median across runs
- the spread between runs
- failed runs
- the test conditions

**Metrics in the report:**
- single-core and multicore CPU
- random IOPS
- idle RAM overhead
- TCP up/down
- UDP jitter and packet loss
- LAN p95 latency and internet latency
- TPS and p95 MSPT at 30 players
- max stable players
- peak RAM
- 24-hour reliability
- Codex task success rate
- overall score out of 100

**Suggested project layout:**

```text
minecraft-server-benchmark/
├── README.md
├── configs/   vmware.yaml docker-desktop.yaml colima.yaml parallels.yaml utm.yaml workloads.yaml
├── scripts/   inventory.sh benchmark-{cpu,memory,disk,network,minecraft,reliability}.sh monitor-host.sh run-all.sh
├── analysis/  aggregate.py statistics.py plot-results.py rank-platforms.py
├── results/   raw/ processed/ figures/
└── reports/   benchmark-report.html benchmark-summary.csv
```

(The chat also had a "master prompt for Codex" section, but its text
wasn't in the paste.)

### 10.10 Time estimate (planning only)

| Phase | Time |
|---|---|
| Inventory and building the benchmarks | 2–4 h |
| Installing the setups | 2–4 h |
| System benchmarks | 3–5 h |
| Network benchmarks | 4–8 h |
| Minecraft benchmarks | 12–30 h |
| CPU/RAM tuning | 3–6 h |
| Finalist stability | 48–72 h |
| Winner endurance | 72 h |
| Report | 1–2 h |

> **Central Town note:**
> - This is several days of machine time. Per AGENTS.md, it is a new
>   experiment that needs its own approved plan before anything runs.
> - Network checks need a second computer and Ethernet, and nothing in the
>   repo records either yet.
> - Whichever setup wins, the 26.70 upgrade (section 7) still decides which
>   server version you deploy.
