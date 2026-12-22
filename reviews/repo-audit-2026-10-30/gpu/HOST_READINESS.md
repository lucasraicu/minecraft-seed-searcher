> Organized review copy, October 30, 2026. [Original source](../../../docs/gpu/HOST_READINESS.md). Original dates, status and limitations remain authoritative; relative links have been adjusted.

# GPU host readiness

For the personal 2048 × 2048 workload, see the October 30
[V100 execution and durable-storage plan](PERSONAL_2048_V100_EXECUTION_PLAN.md).
It uses the reported fleet below and excludes public catalog/server work;
implementation approval and independent plan review remain pending.

No GPU host has been accessed. The profiles below were supplied by the user;
they are not verified inventory or measured capacity.

| Field | 8Socket | compute-host |
|---|---|---|
| CPU, as supplied | INTEL SP 8160 | INTEL SP 8160 |
| Cores / threads | 192 / 384 | 48 / 96 |
| Clock | 2.1 GHz | 2.1 GHz |
| RAM | 768 GB | 384 GB |
| GPUs | 8 × Nvidia V100, 32 GB each | 8 × Nvidia V100, 16 GB each |
| Aggregate GPU memory | 256 GB | 128 GB |
| Storage, as supplied | 1 TB | “1/2 TB” — unresolved |
| OS, as supplied | Ubuntu Linux 26, x86-64 | Ubuntu Linux 26, x86-64 |

GPU memory remains per device; the aggregate does not establish one shared allocation.
Confirm CPU/socket counts, NUMA nodes, PCIe versus SXM boards, interconnects, actual
VRAM, usable disk capacity, disk type/filesystem, exact OS release and driver before
choosing affinities, queue sizes or retention capacity.

## Inventory after access is available

Run from the repository on each host:

```sh
python3 docs/gpu/host_inventory.py > gpu-host-inventory.json
```

The script prints JSON and performs read-only commands. It installs nothing and
does not change GPU settings, databases or services. Each command has a 5-second
deadline and a 16-KiB output cap; the run has a 60-second budget. Missing commands,
timeouts, truncated output and nonzero exits are explicit incomplete results.
Do not interpret an incomplete receipt as a hardware qualification pass.

## Current execution policy

The user's October 23 clarification supersedes automatic CPU fallback language in
[the earlier contract](GPU_CONTRACT_V1.md), including its sections 5, 8 and gate 7
and the JSON acceptance gate “CPU fallback and rollback.” Preserve those original
contract bytes as historical evidence. A device failure, unsupported GPU operation,
parity mismatch or exhausted bounded subdivision must report error/pending and
must not silently rerun the GPU stage on the CPU. Preserve the durable replay
position; only an explicit operator recovery may resume work.

The existing `forward_cpu` transport verdict means normal continuation into required
CPU stages. It is not device-failure substitution: viability, biome classification,
scoring, public admission and durable retention/publication remain required CPU
work. Initial device kernels cover only seed mapping and raw village placement.
The current local work does not replace the production search pipeline.

Keep SQLite and the saved seeds. Historical seed-data readers and identity handling
remain supported. There is no database replacement or seed migration in this work.

## Gates before a device implementation is adopted

1. Inventory both hosts and resolve every field above. Select one actual V100 and
   record driver, compiler, CPU/native source and device build hashes. Select a
   compatible CUDA 12.x toolchain targeting `sm_70`, with a supported host compiler
   and build environment. CUDA 13 removed offline compilation and library support
   for Volta; NVIDIA directs these builds to toolkits through 12.x.
   [NVIDIA CUDA 13 release notes](https://docs.nvidia.com/cuda/archive/13.0.0/cuda-toolkit-release-notes/#deprecated-architectures).
2. Freeze the device contract identity with the current explicit-failure policy
   before creating any device checkpoint. Reuse the existing frame ABI: 84-byte
   prefix, 4-MiB frame, 16,384 inputs maximum and two in-flight frames / 8 MiB.
   Local frame/adapter tests remain a required deliverable; inventory is not their
   substitute.
3. Verify one-V100 exact results against the
   [CPU reference vectors](../../pre-gpu-implementation-2026-10-22/CPU_REFERENCE_VECTORS.json),
   including signed extremes, low32 siblings, negative coordinates, boundaries,
   duplicates and overflow. CPU/device predictor parity does not certify game behavior.
4. Exercise malformed/reordered/duplicate/missing frames, cancellation, device loss,
   overflow, queue backpressure and commit/ack crashes. Every selected input needs
   a disposition. Public admission must not depend on personal rejection. Advance
   acknowledgement only after durable CPU continuation succeeds.
5. Measure fixed work end to end: kernel, transfer, CPU continuation, writer/fsync,
   publication and simultaneous guarded queries. Report raw inputs/sec, completed
   observations/sec and retained useful worlds/hour separately. Replayed known
   worlds measure benchmark traffic, not discovery yield.
6. Scale 1 → 2 → 4 → 8 devices only after exactness and recovery pass. Measure
   NUMA/interconnect and writer saturation at every step; device count alone is
   not a speedup estimate. Revisit database choices from these measurements.

Actual inventory, CUDA build, one-V100 parity/recovery/throughput and scaling are
open until host access exists. Local tests cannot establish those results.
