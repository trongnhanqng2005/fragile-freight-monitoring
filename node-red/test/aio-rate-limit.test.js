const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const flow = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "flows.json"), "utf8"),
);
const aioFunction = flow.find((node) => node.id === "ff-aio-values");

assert.ok(aioFunction, "Adafruit IO feed function exists in flows.json");

function createRunner() {
  const state = new Map();
  let now = 100_000;
  const context = {
    get: (key) => state.get(key),
    set: (key, value) => state.set(key, value),
  };
  const date = { now: () => now };
  const runFunction = new Function("msg", "context", "Date", aioFunction.func);

  return {
    state,
    run(payload, elapsedMs = 0) {
      now = 100_000 + elapsedMs;
      return runFunction({ payload }, context, date);
    },
    now: () => now,
  };
}

test("publishes the initial values and throttles unchanged telemetry", () => {
  const runner = createRunner();

  const first = runner.run({ gForce: 0.95, status: "SAFE" });
  assert.equal(first[0].topic, "YOUR_AIO_USERNAME/feeds/fragile-gforce");
  assert.equal(first[0].payload, 0.95);
  assert.equal(first[1].topic, "YOUR_AIO_USERNAME/feeds/fragile-status");
  assert.equal(first[1].payload, "SAFE");

  assert.deepEqual(
    runner.run({ gForce: 0.96, status: "SAFE" }, 3_000),
    [null, null],
  );

  const nextGForce = runner.run(
    { gForce: 1.54, status: "WARNING" },
    4_500,
  );
  assert.equal(nextGForce[0].payload, 1.54);
  assert.equal(nextGForce[1], null);

  const transition = runner.run(
    { gForce: 1.55, status: "WARNING" },
    6_500,
  );
  assert.equal(transition[0], null);
  assert.equal(transition[1].payload, "WARNING");
});

test("keeps both feeds within 24 combined points in every rolling minute", () => {
  const runner = createRunner();
  const gForcePublishedAt = [];
  const statusPublishedAt = [];

  for (let elapsedMs = 0; elapsedMs < 120_000; elapsedMs += 100) {
    const sample = elapsedMs / 100;
    const statuses = ["SAFE", "WARNING", "DANGER"];
    const outputs = runner.run(
      {
        gForce: 1 + elapsedMs / 100_000,
        status: statuses[sample % statuses.length],
      },
      elapsedMs,
    );

    if (outputs[0]) gForcePublishedAt.push(runner.now());
    if (outputs[1]) statusPublishedAt.push(runner.now());

    const gForcePointsInWindow = gForcePublishedAt.filter(
      (timestamp) => timestamp > runner.now() - 60_000,
    ).length;
    const statusPointsInWindow = statusPublishedAt.filter(
      (timestamp) => timestamp > runner.now() - 60_000,
    ).length;

    assert.ok(
      gForcePointsInWindow <= 14,
      `expected at most 14 G-force points in a rolling minute, got ${gForcePointsInWindow}`,
    );
    assert.ok(
      statusPointsInWindow <= 10,
      `expected at most 10 status points in a rolling minute, got ${statusPointsInWindow}`,
    );
    assert.ok(
      gForcePointsInWindow + statusPointsInWindow <= 24,
      `expected at most 24 combined points in a rolling minute, got ${gForcePointsInWindow + statusPointsInWindow}`,
    );
  }

  const lastMinuteStart = runner.now() - 60_000;
  assert.equal(
    gForcePublishedAt.filter((timestamp) => timestamp > lastMinuteStart).length,
    13,
  );
  assert.equal(
    statusPublishedAt.filter((timestamp) => timestamp > lastMinuteStart).length,
    9,
  );
  assert.equal(gForcePublishedAt.length, 27);
  assert.equal(statusPublishedAt.length, 19);
});

test("sends the latest changed status when its minimum interval elapses", () => {
  const runner = createRunner();
  const statuses = ["SAFE", "WARNING", "DANGER"];

  for (let second = 0; second < 70; second += 1) {
    runner.run(
      { gForce: 1.2, status: statuses[second % statuses.length] },
      second * 1_000,
    );
  }

  const latestStatus =
    runner.state.get("lastS") === "SAFE" ? "DANGER" : "SAFE";
  const output = runner.run(
    { gForce: 1.9, status: latestStatus },
    70_000,
  );

  assert.equal(output[1].payload, latestStatus);
});
