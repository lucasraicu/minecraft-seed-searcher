# Bedrock Economy Addon Headless Automated Testing

This document describes the automated headless verification framework for the Bedrock Economy addon, covering runtime validation, probe specifications, safety controls, and coordinator usage.

## 1. Overview and Architecture

The headless verification framework safely provisions an ephemeral, network-isolated Minecraft Bedrock Dedicated Server (BDS) runtime within Docker to probe script engine capabilities, dynamic property persistence, command registration, and structure loading without requiring interactive client connections.

### Components
- **Test Harness (`server-addons/economy/tools/bedrock/harness.py`)**: Python coordinator script that manages staging generation, lifecycle management, global concurrency locking, Docker provisioning, log parsing, and receipt validation.
- **Probe Script (`server-addons/economy/tools/bedrock/probe.js`)**: In-engine JavaScript probe targeting `@minecraft/server` (v2.10.0) and `@minecraft/server-ui` (v2.2.0) executed directly by BDS QuickJS runtime upon world boot.
- **Unit / Self Tests (`server-addons/economy/tests/bedrock/test_harness.py`)**: Comprehensive offline safety, validation, and parsing unit tests.

## 2. Safety and Isolation Invariants

The harness adheres to strict safety guarantees to ensure stability on developer and coordinator systems:
- **Default Inert**: Running the harness with no arguments displays command help and exits cleanly without provisioning containers or modifying the filesystem.
- **Disposable Staging Roots**: The staging directory passed via `--root` must be an absolute path and must be marked with `.economy_harness_disposable`. The harness strictly refuses repository roots, paths inside git repositories, system filesystem roots (`/`), and existing BDS installations (`bedrock_server`).
- **Network Isolation & Pinned Image**: Uses Docker image `bedrock-verification-poc:1.26.52.3` with `--network=none` and `--pull=never`. No network ports are published.
- **Resource Constraints**: Capped at `--cpus=4` and `--memory=4g`.
- **Bounded Lifetimes**: Hard wall-clock cap of 120 seconds per run (default 90s). Charged against a 1800s automated testing budget category.
- **Exclusive Concurrency Lock**: Global flock at `/tmp/bds_global_harness.lock` ensures only one BDS instance executes at any time.
- **Owned Container Cleanup**: Every container is assigned an isolated run ID and tagged with `economy-harness-owner` and `economy-harness-id`. Cleanup inspects container labels *before* issuing `stop` or `rm`, aborting if any label mismatch is detected.

## 3. Engine Capabilities and Probe Coverage

The probe verifies actual Bedrock engine capabilities using only direct known official APIs:
- **Survival Configuration**: Verified on production survival configuration (`gamemode=survival`, `allow-cheats=false`, `online-mode=true`, `tick-distance=4`).
- **Dynamic Properties**: Evaluates `world.setDynamicProperty` and `world.getDynamicProperty` for number and string storage.
- **Custom Commands**: Validates `system.registerCommand` with `cheatsRequired: false`. Separately validates `world.beforeEvents.chatSend` and `system.afterEvents.scriptEventReceive` for cheat-free command dispatch.
- **Structure Loading**: Probes `world.structureManager.get` and `world.structureManager.place` for `bank.mcstructure`. Unloaded chunk placements are tracked as `unresolved_unloaded_chunks` rather than false passes.
- **Structure Overrides**: The `--bank` argument allows supplying raw or candidate repair structures to verify real engine deserialization. Load success is only claimed if the engine returns a valid loaded structure.

### Headless Limitations
The probe explicitly reports known headless limitations in every receipt:
1. No client attached: UI forms (`ActionFormData`, `ModalFormData`, `MessageFormData`) cannot be interactively rendered or validated.
2. No real players or mock players present: Player authentication, offline-identity verification, and player-bound properties require explicit fullstack client verification.
3. Chunk generation requires player presence: Placement in unloaded chunks remains unresolved without active chunk tickers.

## 4. Usage Instructions

### Running Self-Tests (Offline / No Docker)
To execute the offline safety and parsing unit tests:
```bash
python3 server-addons/economy/tools/bedrock/harness.py --self-test
```

### Running BDS Probe (Coordinator Execution)
To provision and execute a full headless BDS verification run:
```bash
python3 server-addons/economy/tools/bedrock/harness.py \
  --run \
  --root /tmp/disposable_staging_root \
  --bank /path/to/bank.mcstructure \
  --timeout 90
```

The run outputs structured JSON containing the run status (`PASS`, `FAIL`), parsed receipt data, errors, resource usage, and headless limitations.
