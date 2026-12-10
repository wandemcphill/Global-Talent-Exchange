# GTEX game asset manifest

## Evaluated and not integrated

| Field | Value |
| --- | --- |
| Name | Kenney Sports Pack |
| Creator | Kenney (Kenney Vleugels) |
| Source | https://kenney.nl/assets/sports-pack |
| Mirror noted | https://opengameart.org/content/sports-pack-350 |
| Version | Released 29 April 2017, about 380 files, about 1.3 MB |
| Formats | PNG, spritesheets, vectors |
| License | CC0 1.0 |
| Commercial use | Allowed |
| Redistribution | Allowed |
| Attribution | Not required |
| Modifications | None. The pack was not copied into the repo. |
| Why it is not in the build | The pack is prototype top-down art. The live pitch draws players from the baked atlas in `frontend/react-shell/src/match2d/playerRig.ts` and a generated ball texture (`rasterBall`). Swapping that atlas for the Kenney sheet would break frame layout and kit identity. It is a legal source for a later rig, not a drop-in for the current broadcast picture. |

## Not used

Football Manager graphics, commentary, badges, and player likenesses were not used.

## Already in the product

The broadcast pitch, kits, and player atlas already in `frontend/react-shell/src/match2d/` remain the picture. This mission did not replace them.
