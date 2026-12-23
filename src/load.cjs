"use strict";

// Apart from `start.cjs`, because the oldest Nodes cannot read an `import()`.
import("./cli.js").catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
