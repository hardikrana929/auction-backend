"use strict";
/* Link generation, public form and submission with a customised form (models mocked). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("module");

const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "mongoose") return path.join(__dirname, "__fake_mongoose3.js");
  return orig.call(this, request, ...rest);
};
require.cache[path.join(__dirname, "__fake_mongoose3.js")] = { id: "m", filename: "m", loaded: true, exports: {} };

const stub = (rel, exports) => {
  const full = require.resolve(path.join("..", rel));
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};
const chain = (get) => { const a = { select: () => a, then: (f, r) => Promise.resolve().then(get).then(f, r) }; return a; };

const TOKEN = "t".repeat(32);
let auction; let created;
const makeAuction = (extra = {}) => ({
  _id: "a1", name: "Cup", status: "upcoming", playerRegistrationToken: TOKEN, playerRegistrationOpen: true,
  minimumBid: 100000, teamBudget: 10000000, playerRegistrationForm: undefined, markModified() {}, async save() {}, ...extra,
});
stub("models/Auction.js", { findById: () => chain(() => auction), findOne: () => chain(() => auction), updateOne: async () => {} });
stub("models/Player.js", {
  countDocuments: async () => 0,
  exists: async () => null,
  create: async (doc) => { created = doc; return { fullName: doc.fullName, lastName: doc.lastName, role: doc.role }; },
});
stub("utils/playerNumbers.js", { reserveAuctionNumbers: async () => 7 });
stub("utils/imageValidation.js", { validateImageBuffer: () => true });
stub("utils/cloudinaryUpload.js", { uploadToCloudinary: async () => ({ secure_url: "https://x/y.png", public_id: "y" }), deleteFromCloudinary: async () => {} });

const ctl = require("../controllers/playerRegistrationController");
const call = (fn, req) => new Promise((resolve, reject) => {
  const r = { code: 200 };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => ((r.body = b), resolve(r));
  fn(req, r, reject);
});
const body = { fullName: "Rohit", lastName: "Sharma", contactNo: "9876543210", villageTown: "Rajkot", role: "Batsman" };

test("generate with a form saves it (core fields locked) and returns it; the link stays the same", async () => {
  auction = makeAuction();
  const r = await call(ctl.generateRegistrationLink, {
    auction: { _id: "a1" },
    body: { form: { fields: { fullName: "hidden", age: "required", bio: "hidden" }, customFields: [{ label: "Shirt size", type: "select", options: "S,M,L", required: true }] } },
  });
  assert.equal(r.code, 200);
  assert.equal(r.body.link.token, TOKEN);
  assert.equal(r.body.link.form.fields.fullName, "required");
  assert.equal(r.body.link.form.fields.age, "required");
  assert.equal(r.body.link.form.fields.bio, "hidden");
  assert.equal(r.body.link.form.customFields[0].id, "c1");
  assert.equal(r.body.link.formCustomized, true);
});

test("an invalid form is refused with a clear message", async () => {
  auction = makeAuction();
  const r = await call(ctl.generateRegistrationLink, { auction: { _id: "a1" }, body: { form: { customFields: [{ label: "Shirt", type: "select", options: "S" }] } } });
  assert.equal(r.code, 400);
  assert.match(r.body.message, /at least 2 options/);
});

test("the public page gets the chosen form", async () => {
  auction = makeAuction({ playerRegistrationForm: { fields: { age: "hidden" }, customFields: [{ label: "Previous team", type: "text" }] } });
  const r = await call(ctl.getPublicRegistration, { params: { token: TOKEN } });
  assert.equal(r.body.form.fields.age, "hidden");
  assert.equal(r.body.form.customFields[0].label, "Previous team");
});

test("submit: custom answers are saved; a hidden field is ignored", async () => {
  auction = makeAuction({ playerRegistrationForm: { fields: { age: "hidden" }, customFields: [{ label: "Shirt size", type: "select", options: ["S", "M"], required: true }] } });
  const r = await call(ctl.submitPublicRegistration, { params: { token: TOKEN }, body: { ...body, age: "33", custom_c1: "M" } });
  assert.equal(r.code, 201, JSON.stringify(r.body));
  assert.deepEqual(created.customFields, [{ label: "Shirt size", value: "M" }]);
  assert.equal(created.age, undefined);
  assert.equal(created.registrationSource, "self_registered");
});

test("submit: a missing required custom answer and a missing required photo are refused", async () => {
  auction = makeAuction({ playerRegistrationForm: { fields: { photo: "required" }, customFields: [{ label: "Shirt size", type: "text", required: true }] } });
  let r = await call(ctl.submitPublicRegistration, { params: { token: TOKEN }, body, file: { buffer: Buffer.from("x"), mimetype: "image/png" } });
  assert.equal(r.code, 400); assert.match(r.body.message, /Shirt size is required/);
  r = await call(ctl.submitPublicRegistration, { params: { token: TOKEN }, body: { ...body, custom_c1: "M" } });
  assert.equal(r.code, 400); assert.match(r.body.message, /Photo is required/);
});
