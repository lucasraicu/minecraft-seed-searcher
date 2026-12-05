# Disposable Hunting Cache input test

The client speaks Bedrock 1.26.60 NetherNet over the loopback HTTP signaling endpoint. It joins a dedicated internal Docker network with no published ports. The server accepts an offline identity only in this disposable test. A connected client, an inventory packet or an outbound click alone never qualifies placement. The native fixture requires the server's genuine held-item interaction, Land Claim response, original item consumption, verified chest and stopped restart.

Build from this directory using the reviewed go.mod and go.sum. Use an external output path and point TOWN_CACHE_CLIENT_BINARY to that Linux amd64 executable. The capture driver takes the same seed-bank backup as the ordinary market test. Restore needs the exact capture result and paired backup. Both phases charge the active machine grant.

    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o /tmp/town-cache-client .
    python3 run.py --help

Runs 122–125 established a genuine network session and server teleport. Run 124 observed the single held item from the equipment update and sent the selected block use through PlayerAuthInput. Run 125 used the standalone InventoryTransaction. Neither produced the server's playerInteractWithBlock callback. The native placement and restore remain open. The next client comparison needs to capture the first real handheld use and the server event on a disposable world, including the selected item, face and target. Do not infer that an ordinary player will reproduce the headless result.

### Final signed-in phone session

Once the candidate market bundle, bank backup and native allowance are ready, supply the host's private LAN IPv4 address and the tester's signed-in gamertag to the capture command:

```sh
python3 run.py capture --seed-bank-backup "$BANK_BACKUP" --phone-lan "$LAN_IP" --tester "$TESTER_GAMERTAG" --tester-allowlist "$KNOWN_ALLOWLIST" --execute
```

Join the specified LAN address on port 19142 and type `!cachecheck`. Follow each tap prompt on the phone. The disposable server requires authentication, enables the tester allowlist and assigns member permissions to that authenticated account. The local allowlist supplies its Xbox account ID. The simulated market setup operator retains its required permissions. Its Docker port mappings are bound to the supplied local address. The fixture records the interaction and verifies consumption and chest contents. Restore from the resulting passing capture and paired backup using the same candidate. Omit `--execute` for the candidate preflight. Real connectivity and placement still require player acceptance.
