# Central Town RC1 and seed tools

This export contains the [1.26.71.1 server framework](../server-framework/1.26.71.1/README.md), [both RC1 overlays](../server-framework/1.26.71.1/packages/device-rc/), the [hosting guide](IMAC-SERVER-HOSTING-GUIDE.md) and [26.70 seed operators](../seed-clustering/26.70/operators/README.md). RC2 remains proposed. The two overlays contain the add-ons and pack configuration. Device acceptance and production approval remain open.

## Verify the download

Use Python 3.11 from the checkout root. These checks run offline.

```sh
python3 -B server-framework/tools/verify_archive.py server-framework/1.26.52.3
cd server-framework/1.26.71.1
python3 -B runtime/release_check.py --self-test
for variant in plain heads; do
  python3 -B runtime/release_check.py "packages/device-rc/Central-Town-1.26.71.1-$variant.zip" "packages/rc-$variant"
done
```

The [rebuild guide](../server-framework/1.26.71.1/deployment/RELEASE.md) describes local requirements. Install the pinned dependencies on each machine. Supply the matching Bedrock server separately. Prepared device instances, played worlds, operator grants, account details, local Docker images, installed dependencies and private test workspaces are outside this checkpoint. Keep an independent copy of those inputs for full recovery.

## Configure each machine

The four new Linux seed launchers require independently chosen values for `SEED_USERNAME`, `SEED_HOSTNAME` and `SEED_STORAGE_PATH`. Store them outside the checkout. The [operator guide](../seed-clustering/26.70/operators/README.md) explains the environment and status checks. Historical approval records never authorize a fresh search or deployment.

## Interpret archived evidence

Local account paths, temporary directories, private host identifiers and network endpoints have been replaced in the distributed files. Examples such as `${HOME}`, `${TMPDIR}`, `/example/`, documentation addresses and `.invalid` names represent placeholders. The benchmark's isolated dummy interface uses a synthetic address. Its settings do not describe a reachable server.

[Original and public fingerprints](public-redactions.json) identify changed tracked files by their public paths. The archive inventory and the repacked seed fixtures describe the sanitized bytes. Historical measurements were retained. Old audit records can refer to pre-redaction hashes. Use the original local evidence to audit those hashes. The export does not rewrite earlier Git commits or release assets.
