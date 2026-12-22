# Central Town on Bedrock 1.26.71.1

**[Phone and iPad checklist](deployment/DEVICE-CHECKLIST.md) · [Offline results](verification/RELEASE-CANDIDATE.md) · [Rebuild and recovery](deployment/RELEASE.md)**

Start with the [plain overlay](packages/rc-plain/), then try [heads](packages/rc-heads/). The two stopped device instances live only on the test machine. Each has a separate, stopped copy of the sanitized world. The [verified ZIPs](packages/device-rc/) are server overlays. Device acceptance, a played-world rehearsal and production deployment remain open. [Build 58](../1.26.60.6/) is the unchanged fallback.

## Historical Phase 5 input

The [sealed candidate](packages/candidate/) and its [historical evidence](verification/RESULTS.md) remain the input to the [device assembly](runtime/rc_assemble.py). The following notes describe that earlier checkpoint.

- The [candidate inventory](packages/candidate/files.json) and [change list](packages/candidate/changes.json) describe the reproducible six behavior packs and eight resource packs. The assembled directory contains packs, test module grants and world activation lists. The server executable, credentials and writable saves are separate.
- [Economy](source/server-addons/economy/) uses the target SDK. Its [nine native checks](source/server-addons/economy/generated/competitive-native-qualification.json) passed with paired capture and restore evidence. The custom Land Claim 4.0.0 and dedicated VCMC 2.2.4 scripts were retained.
- [Assembly](runtime/assemble.py) starts from the sealed control. [The final overlay](runtime/safety.py) adds the approved Gravestones bank recovery correction and the World Border magma check. The device build adds the reviewed changes on top of that checkpoint.
- The base, qualification-only and safety directories are historical test inputs. Safety-1 exposed a disconnect error. Safety-2 supplied the isolated native probes. None of those folders is the current candidate.
- [The eight final boots](verification/candidate-boots.json) and [initial comparison](verification/INITIAL-RESULTS.md) describe different builds. The disconnect finding in that report is addressed by the device build.

The [approved plan](../../docs/central-town-device-findings/BUILD58-TO-1.26.71.1-IMPLEMENTATION-PLAN.md) carries forward the December 9 scenarios. Keep server executables, test instances, private configuration, logs and raw native evidence local. Use the [official Bedrock download](https://www.minecraft.net/en-us/download/server/bedrock) for server software. This checkpoint targets exactly 1.26.71.1. A different version needs separate verification.
