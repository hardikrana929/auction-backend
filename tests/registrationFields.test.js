const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePublicPlayerInput } = require("../utils/playerRegistration");
const { REQUIRED_PLAYER_FIELDS } = require("../utils/playerFields");

const auction = { minimumBid: 100000, playerBasePrice: 150000, teamBudget: 10000000 };
const body = {
  fullName: "Rohit", lastName: "Sharma", contactNo: "9876543210",
  villageTown: "Rajkot", role: "Batsman",
};

test("registration requires exactly the same fields as the create-player form", () => {
  assert.ok(validatePublicPlayerInput(body, auction).data);
  for (const field of REQUIRED_PLAYER_FIELDS) {
    const result = validatePublicPlayerInput({ ...body, [field]: "" }, auction);
    assert.match(result.error || "", /required/i, `${field} should be required`);
  }
});

test("registration never takes a base price from the visitor; it comes from the auction", () => {
  const r = validatePublicPlayerInput({ ...body, basePrice: 1 }, auction);
  assert.equal(r.data.basePrice, 150000);
});

test("credential access codes never contain look-alike characters", () => {
  const { generateAccessCode } = require("../utils/credentials");
  for (let i = 0; i < 2000; i += 1)
    assert.match(generateAccessCode(), /^[A-HJ-NP-Z2-9]{8}$/);
});
