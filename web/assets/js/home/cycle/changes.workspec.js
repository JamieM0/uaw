WorkSpec.task("wrap", task => {
  task.onComplete(() => {
    set("tray", "state", "wrapped");
  });
});

WorkSpec.task("load", task => {
  task.onComplete(() => {
    move("tray", "chamber");
  });
});

WorkSpec.task("steam", task => {
  task.onStart(() => {
    set("unit", "state", "running");
  });
  task.onComplete(() => {
    set("unit", "state", "cooling");
    set("tray", "state", "processed");
  });
});

WorkSpec.task("unload", task => {
  task.onComplete(() => {
    move("tray", "rack");
    move("jon", "rack");
    set("tray", "state", "on_hold");
  });
});
