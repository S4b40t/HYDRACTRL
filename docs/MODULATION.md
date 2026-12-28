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
