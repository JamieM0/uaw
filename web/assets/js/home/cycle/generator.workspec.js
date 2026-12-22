const heat = 18;

WorkSpec.onUpdate(ctx => {
  const { get, set, change, random } = ctx;
  const state = get("unit", "state");
  const temp = get("unit", "temp");
  const target = get("unit", "target");

  if (state === "running") {
    const rise = heat + Math.round(random() * 6) - 3;
    const limit = target + Math.round(random() * 4);
    const next = Math.min(limit, temp + rise);
    set("unit", "temp", next);
    if (next >= target) change("unit", "exposure", 1);
  }

  if (state === "cooling") {
    set("unit", "temp", Math.max(22, temp - 15));
  }
});
