# Device candidate resource-pack overlaps

The world lists VCMC, Stalkers, and BedrockAdvancements consecutively in that order. The release builder names each resource pack by UUID in an explicit list. All three publishers' UI files retain their original contents.

| Screen element | Definition in the shipped packs | Expected owner or device check |
|---|---|---|
| HUD root controls | All three insert differently named children at the front of the HUD root. | VCMC supplies the microphone and megaphone indicators, Stalkers supplies the scare factories and overlay, and Advancements supplies the toast root. Each owns its child. Simultaneous visibility and draw order need a client. |
| Main title text | All three append a binding to the same title label's `#visible`. VCMC tests its voice command strings, Stalkers tests the `pntmc` prefix, and Advancements tests `CUSTOMHUD:`. | VCMC is listed first among these packs. The files append separate bindings. Which write determines visibility on a rendered frame requires a device observation. Test each prefix and an ordinary title while the three packs are active. |
| Title background | VCMC and Advancements append different `#visible` bindings. | Test voice and advancement messages separately for a stray title background. Stalkers does not write this element. |
| Title frame, subtitle frame, subtitle and subtitle background | Only Advancements modifies these paths among the three. | Advancements supplies these overrides. |
| Action bar | Stalkers modifies `hud_actionbar_text`. | Stalkers supplies this override. |
| Long-form menu | Advancements routes `CUSTOMUI:BA` titles to its advancement screen. Its ordinary-title wrapper references `server_form.long_form`. VCMC defines that control and selects its voice panel for VCMC titles, with a default panel for other titles. | Advancements owns advancement screens. VCMC owns its voice menu and supplies the ordinary-form fallback. Check a voice menu, an advancement screen and an ordinary Economy menu on the same client. |
| Custom/modal form | Advancements routes this factory entry to `server_form.custom_form`. VCMC supplies the control, its voice host and its ordinary fallback. | VCMC supplies the custom-form definition. Stalkers ships no server-form file. |

These conclusions come from the candidate's `ui/hud_screen.json` and `ui/server_form.json`. The native server can verify the ordered world lists and exact file contents. A Bedrock client renders the bindings.

### December 1 disposable Economy prototype

The staged Economy overlay targets the server-form factory. The test action and modal titles carry an invisible formatting marker. Their wrapper adds a green header around the native list or input panel. Unmarked forms continue through the original factory controls, including the Advancements tree and the VCMC voice screens. The spike stages successfully in a new directory and is disabled by default. The six-item shopping grid shown in the mockups is a proposed design. The prototype still needs actual Pocket and Classic comparison with the selected resource packs. [Prototype instructions](ui-spike/README.md)
