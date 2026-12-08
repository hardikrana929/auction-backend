const test = require("node:test");
const assert = require("node:assert/strict");
const {
  defaultForm,
  normalizeFormConfig,
  getEffectiveForm,
  toPublicForm,
  validateCustomAnswers,
  CORE_FIELDS,
} = require("../utils/registrationForm");
const { validatePublicPlayerInput } = require("../utils/playerRegistration");

const auction = { minimumBid: 100000, teamBudget: 10000000 };
const body = { fullName: "Rohit", lastName: "Sharma", contactNo: "9876543210", villageTown: "Rajkot", role: "Batsman" };

test("the default form behaves like the original one: five required fields, the rest optional", () => {
  const f = defaultForm();
  CORE_FIELDS.forEach((k) => assert.equal(f.fields[k], "required"));
  assert.equal(f.fields.age, "optional");
  assert.equal(getEffectiveForm({}).fields.photo, "optional");
  assert.ok(validatePublicPlayerInput(body, auction).data);
});

test("core fields can never be hidden or made optional, whatever the client sends", () => {
  const r = normalizeFormConfig({ fields: { fullName: "hidden", contactNo: "optional", role: "hidden", age: "required" } });
  assert.equal(r.form.fields.fullName, "required");
  assert.equal(r.form.fields.contactNo, "required");
  assert.equal(r.form.fields.role, "required");
  assert.equal(r.form.fields.age, "required");
});

test("invalid modes and unknown fields are rejected / dropped", () => {
  assert.match(normalizeFormConfig({ fields: { age: "maybe" } }).error, /Age/);
  const r = normalizeFormConfig({ fields: { hacker: "required" } });
  assert.equal(r.form.fields.hacker, undefined);
});

test("custom fields: names, types, options and the limit are validated", () => {
  assert.match(normalizeFormConfig({ customFields: [{ label: " " }] }).error, /needs a name/);
  assert.match(normalizeFormConfig({ customFields: [{ label: "Age" }] }).error, /already a field/);
  assert.match(normalizeFormConfig({ customFields: [{ label: "Shirt", type: "select", options: "M" }] }).error, /at least 2 options/);
  assert.match(normalizeFormConfig({ customFields: [{ label: "Team" }, { label: "team" }] }).error, /already a field/);
  const many = Array.from({ length: 11 }, (_, i) => ({ label: `Q${i}` }));
  assert.match(normalizeFormConfig({ customFields: many }).error, /at most 10/);
  const ok = normalizeFormConfig({ customFields: [{ label: "Shirt size", type: "select", options: "S, M , L,M", required: true }, { label: "Previous team" }] });
  assert.deepEqual(ok.form.customFields[0], { id: "c1", label: "Shirt size", type: "select", required: true, options: ["S", "M", "L"] });
  assert.equal(ok.form.customFields[1].type, "text");
  assert.equal(ok.form.customFields[1].required, false);
});

test("a required standard field must be answered; optional ones need not be", () => {
  const form = normalizeFormConfig({ fields: { age: "required", bio: "required" } }).form;
  assert.match(validatePublicPlayerInput(body, auction, form).error, /required/);
  assert.match(validatePublicPlayerInput({ ...body, bio: "Opener" }, auction, form).error, /Age is required/);
  assert.match(validatePublicPlayerInput({ ...body, age: "24" }, auction, form).error, /About you is required/);
  assert.ok(validatePublicPlayerInput({ ...body, age: "24", bio: "Opener" }, auction, form).data);
});

test("a hidden field is ignored even if a visitor sends it", () => {
  const form = normalizeFormConfig({ fields: { age: "hidden", whatsappNo: "hidden", bio: "hidden", gender: "hidden" } }).form;
  const r = validatePublicPlayerInput({ ...body, age: "30", whatsappNo: "1234567890", bio: "hello", gender: "Female" }, auction, form);
  assert.equal(r.data.age, undefined);
  assert.equal(r.data.whatsappNo, "");
  assert.equal(r.data.bio, "");
  assert.equal(r.data.gender, "Male"); // the usual default
});

test("required / optional specialization and drop-downs", () => {
  const form = normalizeFormConfig({ fields: { specialization: "required", battingHand: "required" } }).form;
  assert.match(validatePublicPlayerInput(body, auction, form).error, /Batting hand is required/);
  assert.match(validatePublicPlayerInput({ ...body, battingHand: "Left Hand" }, auction, form).error, /Specialization is required/);
  assert.ok(validatePublicPlayerInput({ ...body, battingHand: "Left Hand", specialization: ["Opener"] }, auction, form).data);
});

test("custom answers: required, number, drop-down and text are validated and saved with their label", () => {
  const form = normalizeFormConfig({ customFields: [
    { label: "Shirt size", type: "select", options: "S,M,L", required: true },
    { label: "Matches played", type: "number" },
    { label: "Previous team", type: "text" },
  ] }).form;
  assert.match(validateCustomAnswers({}, form).error, /Shirt size is required/);
  assert.match(validateCustomAnswers({ custom_c1: "XXL" }, form).error, /choose one of the options/);
  assert.match(validateCustomAnswers({ custom_c1: "M", custom_c2: "many" }, form).error, /must be a number/);
  const ok = validatePublicPlayerInput({ ...body, custom_c1: "M", custom_c2: "40", custom_c3: "  " }, auction, form);
  assert.deepEqual(ok.data.customFields, [{ label: "Shirt size", value: "M" }, { label: "Matches played", value: "40" }]);
});

test("the public form never exposes more than modes and custom field definitions", () => {
  const pub = toPublicForm(normalizeFormConfig({ customFields: [{ label: "Shirt size", type: "select", options: "S,M" }] }).form);
  assert.deepEqual(Object.keys(pub).sort(), ["customFields", "fields"]);
  assert.deepEqual(Object.keys(pub.customFields[0]).sort(), ["id", "label", "options", "required", "type"]);
});
