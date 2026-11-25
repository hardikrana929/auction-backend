"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("module");

// mongoose is not needed here: the Player model is replaced by a tiny fake
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "mongoose") return path.join(__dirname, "__fake_mongoose2.js");
  return orig.call(this, request, ...rest);
};
require.cache[path.join(__dirname, "__fake_mongoose2.js")] = { id: "m", filename: "m", loaded: true, exports: {} };

const players = [];
const full = require.resolve("../models/Player.js");
require.cache[full] = {
  id: full, filename: full, loaded: true,
  exports: {
    updateMany: async (filter, update) => {
      let n = 0;
      players.forEach((p) => {
        if (filter.status.$in.includes(p.status) && String(p.auction) === String(filter.auction)) {
          p.basePrice = update.$set.basePrice; n += 1;
        }
      });
      return { modifiedCount: n };
    },
  },
};
const { syncPlayerBasePrices } = require("../utils/basePrice");

test("changing the base price updates every player who is not sold or on the block", async () => {
  players.push(
    { auction: "a1", status: "available", basePrice: 100000 },
    { auction: "a1", status: "unsold", basePrice: 500000 }, // stale old price
    { auction: "a1", status: "auctioning", basePrice: 100000 },
    { auction: "a1", status: "sold", basePrice: 100000 },
    { auction: "a2", status: "available", basePrice: 100000 }, // another auction
  );
  const n = await syncPlayerBasePrices("a1", 200000);
  assert.equal(n, 2);
  assert.deepEqual(players.map((p) => p.basePrice), [200000, 200000, 100000, 100000, 100000]);
});

test("an invalid price changes nothing", async () => {
  assert.equal(await syncPlayerBasePrices("a1", 0), 0);
  assert.equal(await syncPlayerBasePrices("a1", "abc"), 0);
});
