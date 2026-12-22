WorkSpec.constraint("cycle.exposure", ctx => {
  const end = ctx.times().find(time =>
    ctx.getAt(time, "unit", "state") === "cooling"
  );
  if (end === undefined) return null;

  const held = ctx.getAt(end, "unit", "exposure");
  const required = ctx.getAt(end, "unit", "required");
  const target = ctx.getAt(end, "unit", "target");
  if (held >= required) return null;

  return {
    time: end, objects: ["unit", "tray"],
    property: "exposure", severity: "error",
    observed: held, expected: { min: required },
    message: `The load held ${target} °C for ${held} of ${required} required minutes.`
  };
});
