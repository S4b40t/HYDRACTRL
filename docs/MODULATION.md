# MOD parameter descriptors

Use `modulationEligible: true` in `hydractrl.parameters.define` to offer a parameter in MOD with no dedicated control and no initial processor.

```js
const memory = hydractrl.parameters.define({
  id: "memory", name: "Memory", kind: "continuous", unit: "ratio",
  min: 0, max: 0.97, default: 0.83, modulationEligible: true
})
```

Eligibility is separate from preset capture (`eligible`), MIDI binding and pickup. Explicit false opts out. When omitted, either a descriptor's existing `modId` or its `modulation` configuration implies eligibility. Other descriptors stay out by default, including REACT, amount controls, navigation, momentary actions and plain mapped faders. Use a separate stable ID for the amount control. Binding and MIDI dispatch are unchanged.

In Specimen 01 select MOD → All → Memory → Create modulation. This creates a disabled draft starting at 0.10 amount. Choose a source and motion, then press Enable. Save persists the chosen state to the selected layer. Disable retains the configuration and returns to manual. Bypass is temporary. Restore Inherited removes the selected layer. A parameter with no remaining configuration remains available in All.

A configured source uses its signed amount multiplied by the dedicated control value, or 1 when the control is absent. Bipolar CC remapping is available with a dedicated control. REACT multiplies Audio only. An existing saved configuration without an enabled field retains its previous active behavior. Disabled configurations allocate no processor. Selecting a parameter never creates a configuration.

Position and Density in the fixture preserve their existing amount controls. Memory demonstrates independent amount control. A previous copy of the fixture must be replaced in disposable review storage to see the new descriptor. No production scene conversion is required.

## Portable biotech.6

Reset to Saved and Restore Inherited interpret an existing configuration without an enabled flag as active. Explicit false remains off. An absent inherited configuration removes the processor. Only a new configuration starts disabled at amount 0.10. A legacy scene relying solely on metadata to expose a parameter needs modulationEligible on its descriptor unless it already declares modId or modulation. The pre-.5 Specimen used descriptor declarations and needs no migration for those targets.

An asterisk in MOD identifies an unsaved configuration for this output. The target row and header show the destination. Undo edits manually, reset, or save to clear it. Runtime drafts are scoped to the running output, separate from persisted snapshots and manual preset changes. Bypass remains temporary. Switching scenes can replace the running draft.

Presets lists Initial first. LIVE marks the running preset. The highlighted row is the destination for explicit recall. If a live preset disappears, the current parameter values remain without a LIVE label until another recall or save. Manage presets expands the administration controls. Both panels have separate geometry and independent popup windows.

With Portable closed, build the client and desktop server, then from desktop run node scripts/biotech-panels.mjs with a screenshot directory argument. It launches a temporary Electron profile with Specimen 01, tests both panels and restarts Electron. The dual-output checks are in scripts/smoke.mjs with --dev --biotech.
