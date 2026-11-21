# Diamond and coin progression comparison — 2026-10-25

Status: research/proposals ONLY. No approved plan, peg, fee, tier, lottery rule, or gameplay code changed. Existing all-systems implementation remains incomplete; persistence architecture amendment remains unapproved. User requested comparison, not adoption.

## Evidence and limitations
2048*2048 = 4,194,304 horizontal blocks = 16,384 full-chunk area equivalents. Non-chunk-aligned boundaries intersect additional partial chunks. This is NOT an ore census. Actual remaining ore requires the actual seed, border coordinates, generation/version/addon history, and generated terrain; server.properties level-seed=12345 alone is not a verified saved-world seed. No live survey, new world generation, seed campaign or live mutation was performed.

Official Bedrock 1.20.30 notes confirm increased deep diamond generation, but give no measured per-chunk average: https://www.minecraft.net/en-us/article/minecraft-1-20-30-update-now-available-bedrock . Mojang feature documentation confirms conditional placement/replacement; configured attempts must not be equated with realized ore: https://mojang.github.io/bedrock-samples/Features.html .

Sensitivity only, NOT a forecast or measured low/high confidence interval: if actual average ore density were 10,30,50 blocks per full chunk, area-equivalent ore totals would be 163840,491520,819200 respectively. No value is established as this seed's density. Mineable/discoverable share, Fortune, loot, gear consumption and deposits remain unknown. Economic supply is actual deposits/withdrawals and held/spendable liabilities, not total underground ore.

## Current approved rules
Deposit10/diamond; withdraw11/diamond;5% seller tax with per-seller carry (NOT per-sale ceiling), half cumulatively burned and half lottery; all withdrawal fees to lottery. Invariant C+J+L+B=10R. R is recorded backing, NOT a separate physical chest. New unlock burns would require an additional persisted burn category and invariant/migration handling; no repurposing tax counters. Lifetime gross sales milestone500coins, wealth1000coins, lottery100/500coins80/20 remain approved.

## Three proposed packages
1. Steady progression:10coins/diamond;stall2listings10coins,+2for5coins nine times=>20listings55coins cumulative. Requests1free,3cost+10,5cost+20=>30cumulative. Both85coins=8.5depositeddiamond-equivalent; nine whole deposited diamonds leave5coins if no trade earnings.
2. Gentler participation:10coins/diamond;stall3for10,5for+5,10for+10,20for+20=>45cumulative. Requests1free,3for+5,5for+10=>15cumulative. Both60coins=6diamonds if deposit-only.
3. Finer denomination:20coins/diamond;same coin costs as option1;withdraw21/diamond if fee remains1coin/diamond. Stall55=2.75diamond-equivalent,requests30=1.5,both85=4.25;five whole deposits leave15coins. Lottery100/500now5/25depositeddiamond-equivalent; wealth1000now50diamond-equivalent, gross500now25. This is a substantial peg/migration/economic repricing proposal, not an approved change. Doubling every coin amount instead would only rename units without improving affordability.

For all three, proposed NEW unlock fees100%lottery rather than additional permanent burn; this is unapproved, separate from existing approved tax split. Request rewards remain fully held separately; browsing/buying/fulfillment free; no recurring rent/per-use fee; stall3doublechests unchanged; global request50 and person5 ceilings preserved. Upgrades persistent per account and charged once, no automatic stall/chest assignment or eviction/refund implied. Existing listings need explicit grandfathering/migration treatment before implementation.

## Liquidity calculations and risks
A newly minted10coins from one diamond is entirely spent on a10coin opening; new sellers then rely on other funded buyers or free request fulfillment for revenue. Trading does not mint money. Coins can be earned without personally mining diamonds. With5%tax,2000gross coins of sales by sellers with exact whole tax yields100tax:50burned/50lottery. Lottery allocation is temporarily unavailable until settlement, not instant redistribution or new money. Burn does not decrease R or destroy a physical inventory diamond.

At current peg,100/500coin prize reservation represents10/50diamond-equivalent. If total unburned funds available to fund a selected500coin round are below500, that round cannot fully fund yet. Existing80/20 choice and two-paid-account gate remain approved; do not silently downgrade/reroll. Measure this bootstrap risk before release and seek explicit tuning approval if a change is proposed.

Rejected worker overstatements: a5coin residual is spendable, not inherently stranded; lottery recycling does not guarantee indefinite liquidity or prompt payout; coins/diamonds are not a literal physical vault chest;5% whole-money compounding is not a validated server economy simulation; request fulfillment is one on-ramp, not the only one (transfers/sales also redistribute). No measured mining rates or exact ore counts were supplied by the worker.

Read-only Gemini High second opinion c128869d7a2f succeeded/process0/denied_actions[]/no edits; independently reviewed against arithmetic and approved source. Worker recommended free starters and no additional burn; its ranking was advisory, not automatically adopted. All options remain proposals.
