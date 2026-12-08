/**
 * Configurable player registration form.
 *
 * The organiser chooses, before generating the public link, what the form
 * asks for:
 *   - the five CORE fields (first name, last name, mobile number, village/town,
 *     role) are always asked and always required - the whole system relies on
 *     them (they are required everywhere a player is created);
 *   - every other standard field can be  required | optional | hidden;
 *   - the organiser can add CUSTOM fields (text, number, long text or a
 *     drop-down) that are required or optional.
 *
 * A form that was never customised behaves exactly like the original form.
 */
const CORE_FIELDS = ["fullName", "lastName", "contactNo", "villageTown", "role"];
const CONFIGURABLE_FIELDS = [
  "photo",
  "whatsappNo",
  "age",
  "gender",
  "battingHand",
  "bowlingStyle",
  "experience",
  "specialization",
  "bio",
];
const ALL_FIELDS = [...CORE_FIELDS, ...CONFIGURABLE_FIELDS];

const FIELD_LABELS = {
  fullName: "First name",
  lastName: "Last name",
  contactNo: "Mobile number",
  villageTown: "Village / Town",
  role: "Playing role",
  photo: "Photo",
  whatsappNo: "WhatsApp number",
  age: "Age",
  gender: "Gender",
  battingHand: "Batting hand",
  bowlingStyle: "Bowling style",
  experience: "Experience (years)",
  specialization: "Specialization",
  bio: "About you",
};

const MODES = ["required", "optional", "hidden"];
const CUSTOM_TYPES = ["text", "number", "textarea", "select"];
const MAX_CUSTOM_FIELDS = 10;
const MAX_LABEL = 60;
const MAX_OPTION = 40;

const LIMITS = { text: 200, number: 20, textarea: 500, select: MAX_OPTION };

const defaultForm = () => ({
  fields: Object.fromEntries(
    ALL_FIELDS.map((key) => [key, CORE_FIELDS.includes(key) ? "required" : "optional"]),
  ),
  customFields: [],
});

const clean = (value) => (typeof value === "string" ? value.trim() : "");

const parseOptions = (value) => {
  const list = Array.isArray(value) ? value : String(value ?? "").split(",");
  const seen = new Set();
  const options = [];
  list.forEach((item) => {
    const option = clean(String(item));
    const key = option.toLowerCase();
    if (option && !seen.has(key)) {
      seen.add(key);
      options.push(option);
    }
  });
  return options;
};

/**
 * Validates what the organiser sent and returns a clean, safe config.
 * Core fields are forced to "required" whatever the client sent; unknown keys
 * are dropped; custom field ids are assigned here (c1, c2, ...).
 * @returns {{ error: string } | { form: object }}
 */
const normalizeFormConfig = (input) => {
  const form = defaultForm();
  const sentFields = input && typeof input.fields === "object" && input.fields ? input.fields : {};

  for (const key of CONFIGURABLE_FIELDS) {
    const mode = sentFields[key];
    if (mode === undefined) continue;
    if (!MODES.includes(mode)) return { error: `Invalid setting for ${FIELD_LABELS[key]}.` };
    form.fields[key] = mode;
  }

  const sentCustom = Array.isArray(input?.customFields) ? input.customFields : [];
  if (sentCustom.length > MAX_CUSTOM_FIELDS) {
    return { error: `You can add at most ${MAX_CUSTOM_FIELDS} custom fields.` };
  }

  const usedLabels = new Set(Object.values(FIELD_LABELS).map((l) => l.toLowerCase()));
  for (let i = 0; i < sentCustom.length; i += 1) {
    const item = sentCustom[i] || {};
    const label = clean(item.label);
    if (!label) return { error: `Custom field ${i + 1} needs a name.` };
    if (label.length > MAX_LABEL) {
      return { error: `Custom field names can be at most ${MAX_LABEL} characters.` };
    }
    if (usedLabels.has(label.toLowerCase())) {
      return { error: `“${label}” is already a field on the form. Use a different name.` };
    }
    usedLabels.add(label.toLowerCase());

    const type = CUSTOM_TYPES.includes(item.type) ? item.type : "text";
    const field = { id: `c${i + 1}`, label, type, required: item.required === true, options: [] };

    if (type === "select") {
      field.options = parseOptions(item.options);
      if (field.options.length < 2) {
        return { error: `“${label}” needs at least 2 options for the drop-down.` };
      }
      if (field.options.length > 12 || field.options.some((o) => o.length > MAX_OPTION)) {
        return { error: `“${label}”: up to 12 options of ${MAX_OPTION} characters each.` };
      }
    }
    form.customFields.push(field);
  }
  return { form };
};

/** The form of an auction: its saved config, or the default one. Always safe to use. */
const getEffectiveForm = (auction) => {
  const saved = auction?.playerRegistrationForm;
  if (!saved) return defaultForm();
  const result = normalizeFormConfig(saved);
  return result.form || defaultForm();
};

/** What the public page needs (modes + custom fields) and nothing else. */
const toPublicForm = (form) => ({
  fields: { ...form.fields },
  customFields: form.customFields.map(({ id, label, type, required, options }) => ({
    id,
    label,
    type,
    required,
    options,
  })),
});

/**
 * Validates the answers to the custom fields.
 * Visitors answer with body["custom_<id>"]; anything else is ignored.
 * @returns {{ error: string } | { customFields: {label,value}[] }}
 */
const validateCustomAnswers = (body = {}, form) => {
  const answers = [];
  for (const field of form.customFields) {
    const raw = body[`custom_${field.id}`];
    const value = clean(typeof raw === "string" ? raw : raw === undefined || raw === null ? "" : String(raw));

    if (!value) {
      if (field.required) return { error: `${field.label} is required.` };
      continue;
    }
    if (field.type === "number") {
      if (!Number.isFinite(Number(value)) || value.length > LIMITS.number) {
        return { error: `${field.label} must be a number.` };
      }
    } else if (field.type === "select") {
      if (!field.options.includes(value)) {
        return { error: `${field.label}: please choose one of the options.` };
      }
    } else if (value.length > LIMITS[field.type]) {
      return { error: `${field.label} must be ${LIMITS[field.type]} characters or fewer.` };
    }
    answers.push({ label: field.label, value });
  }
  return { customFields: answers };
};

module.exports = {
  CORE_FIELDS,
  CONFIGURABLE_FIELDS,
  ALL_FIELDS,
  FIELD_LABELS,
  MODES,
  CUSTOM_TYPES,
  MAX_CUSTOM_FIELDS,
  defaultForm,
  normalizeFormConfig,
  getEffectiveForm,
  toPublicForm,
  validateCustomAnswers,
};
