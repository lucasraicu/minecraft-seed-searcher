# Central Town menu previews

Landscape layouts use the selected packs’ item art and illustrative accounts, items and balances. The PNGs are rendered design mockups. Actual touch, controller, native text fit and pack coexistence require the final client round.

| Screen | Phone · 844 × 390 | Tablet · 1024 × 768 |
| --- | --- | --- |
| Teller and general list | [Phone](phone/teller.png) | [Tablet](tablet/teller.png) |
| Transfer confirmation | [Phone](phone/transfer.png) | [Tablet](tablet/transfer.png) |
| Stall listings and paging | [Phone](phone/listings.png) | [Tablet](tablet/listings.png) |
| Seller listings | [Phone](phone/seller.png) | [Tablet](tablet/seller.png) |
| Open item requests | [Phone](phone/request.png) | [Tablet](tablet/request.png) |
| My requests | [Phone](phone/myrequests.png) | [Tablet](tablet/myrequests.png) |
| Bounty board | [Phone](phone/bounties.png) | [Tablet](tablet/bounties.png) |
| Post a bounty | [Phone](phone/bountyconfirm.png) | [Tablet](tablet/bountyconfirm.png) |
| Grave recovery | [Phone](phone/grave.png) | [Tablet](tablet/grave.png) |
| Team management | [Phone](phone/team.png) | [Tablet](tablet/team.png) |
| Claim management | [Phone](phone/claim.png) | [Tablet](tablet/claim.png) |
| Player profile | [Phone](phone/player.png) | [Tablet](tablet/player.png) |
| Team profile | [Phone](phone/teamprofile.png) | [Tablet](tablet/teamprofile.png) |

The HTML preview supports the screen names as URL fragments, for example `preview.html#transfer`. Recreate both PNG sets with `node render.mjs`. Set `CHROME_BINARY` to a local Chrome binary on other systems. The renderer checks the safe-area frame, horizontal overflow, loaded icon images and 44-pixel minimum button height on both layouts.
