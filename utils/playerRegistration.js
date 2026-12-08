const crypto = require("crypto");
const { getAuctionBasePrice } = require("./purseRules");
const {
  getEffectiveForm,
  validateCustomAnswers,
  FIELD_LABELS,
} = require("./registrationForm");

const ROLES = ["Batsman", "Bowler", "All Rounder", "Wicket Keeper"];
const GENDERS = ["Male", "Female", "Other"];
const BATTING_HANDS = ["Right Hand", "Left Hand", "Not Applicable"];
const BOWLING_STYLES = [
  "Right Arm Fast",
  "Right Arm Medium",
  "Left Arm Fast",
  "Left Arm Medium",
  "Right Arm Off Spin",
  "Right Arm Leg Spin",
  "Left Arm Orthodox",
  "Left Arm Chinaman",
  "Does Not Bowl",
];

// Same rule the admin createPlayer endpoint uses for names.
const PERSON_NAME = /^[\p{L}][\p{L} .'-]*$/u;
const TEN_DIGITS = /^\d{10}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

// Players can only be added/registered while the auction has not started.
const REGISTRATION_STATUSES = ["draft", "upcoming"];

// 24 random bytes -> 32 URL-safe characters (192 bits, not guessable).
const generateRegistrationToken = () =>
  crypto.randomBytes(24).toString("base64url");

const isValidRegistrationToken = (value) =>
  typeof value === "string" && TOKEN_PATTERN.test(value);

/**
 * Why a link can't accept registrations right now, or null when it can.
 * "disabled"  -> the organiser closed the link
 * "started"/"completed"/"cancelled" -> the auction status no longer allows players
 */
const getClosedReason = (auction) => {
  if (!auction) return "invalid";
  if (!REGISTRATION_STATUSES.includes(auction.status)) {
    return auction.status === "live" ? "started" : auction.status;
  }
  if (!auction.playerRegistrationOpen) return "disabled";
  return null;
};

const text = (value) => (typeof value === "string" ? value.trim() : "");

const toList = (value) => {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
};

const optionalInt = (value, { min, max, label }) => {
  if (value === undefined || value === null || value === "") {
    return { value: undefined };
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    return { error: `${label} must be a whole number between ${min} and ${max}.` };
  }
  return { value: number };
};

const optionalEnum = (value, allowed, label, fallback) => {
  if (value === undefined || value === null || value === "") {
    return { value: fallback };
  }
  if (typeof value !== "string" || !allowed.includes(value)) {
    return { error: `${label} is not a valid option.` };
  }
  return { value };
};

/**
 * Validate and normalise the body of the PUBLIC player registration form.
 * Only an explicit allow-list of fields is ever copied, so a visitor can never
 * set auction-controlled fields (status, bids, sold team, auction, order...).
 *
 * Base price is NOT chosen by the visitor: every player gets the base price
 * the organiser set when creating the auction.
 *
 * Required fields = REQUIRED_PLAYER_FIELDS (the same ones the admin
 * "create player" form requires).
 *
 * @returns {{ error: string } | { data: object }}
 */
const validatePublicPlayerInput = (body = {}, auction = {}, formConfig) => {
  // What the organiser chose for this form (the original form if nothing was customised).
  const form = formConfig || getEffectiveForm(auction);
  const mode = (key) => form.fields[key] || "optional";
  // A field the organiser hid is not part of the form: whatever a visitor
  // sends for it is ignored.
  const needed = (key) => mode(key) === "required";
  const pick = (key) => (mode(key) === "hidden" ? undefined : body[key]);

  const fullName = text(body.fullName);
  const lastName = text(body.lastName);
  const villageTown = text(body.villageTown);
  const contactNo = text(body.contactNo);
  const whatsappNo = text(pick("whatsappNo"));
  const bio = text(pick("bio"));

  if (!fullName || !lastName || !villageTown || !body.role || !contactNo) {
    return {
      error:
        "First name, last name, mobile number, village/town and role are required.",
    };
  }
  if (
    fullName.length > 100 ||
    lastName.length > 100 ||
    !PERSON_NAME.test(fullName) ||
    !PERSON_NAME.test(lastName)
  ) {
    return {
      error:
        "First and last name may contain letters, spaces, apostrophes, periods, and hyphens only.",
    };
  }
  if (villageTown.length > 100) {
    return { error: "Village/Town is too long." };
  }
  if (!TEN_DIGITS.test(contactNo)) {
    return { error: "Contact number must contain exactly 10 digits." };
  }
  if (needed("whatsappNo") && !whatsappNo) {
    return { error: `${FIELD_LABELS.whatsappNo} is required.` };
  }
  if (whatsappNo && !TEN_DIGITS.test(whatsappNo)) {
    return { error: "WhatsApp number must contain exactly 10 digits." };
  }
  if (needed("bio") && !bio) {
    return { error: `${FIELD_LABELS.bio} is required.` };
  }
  if (bio.length > 500) {
    return { error: "Bio must be 500 characters or fewer." };
  }

  const role = optionalEnum(body.role, ROLES, "Role");
  if (role.error || !role.value) {
    return { error: role.error || "Role is required." };
  }

  // Standard fields the organiser made required must be answered.
  for (const key of ["gender", "battingHand", "bowlingStyle", "age", "experience"]) {
    const value = pick(key);
    if (needed(key) && (value === undefined || value === null || value === "")) {
      return { error: `${FIELD_LABELS[key]} is required.` };
    }
  }
  const gender = optionalEnum(pick("gender"), GENDERS, "Gender", "Male");
  if (gender.error) return { error: gender.error };
  const battingHand = optionalEnum(
    pick("battingHand"),
    BATTING_HANDS,
    "Batting hand",
    "Right Hand",
  );
  if (battingHand.error) return { error: battingHand.error };
  const bowlingStyle = optionalEnum(
    pick("bowlingStyle"),
    BOWLING_STYLES,
    "Bowling style",
    "Does Not Bowl",
  );
  if (bowlingStyle.error) return { error: bowlingStyle.error };

  const age = optionalInt(pick("age"), { min: 10, max: 60, label: "Age" });
  if (age.error) return { error: age.error };
  const experience = optionalInt(pick("experience"), {
    min: 0,
    max: 60,
    label: "Experience",
  });
  if (experience.error) return { error: experience.error };

  const specialization = toList(pick("specialization"))
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
  if (needed("specialization") && specialization.length === 0) {
    return { error: `${FIELD_LABELS.specialization} is required.` };
  }
  if (specialization.length > 10 || specialization.some((s) => s.length > 40)) {
    return {
      error: "Specialization: up to 10 items of 40 characters each.",
    };
  }

  const custom = validateCustomAnswers(body, form);
  if (custom.error) return { error: custom.error };

  const basePrice = getAuctionBasePrice(auction) || 1;
  const budget = Number(auction.teamBudget ?? auction.startingBudget);
  if (Number.isFinite(budget) && basePrice > budget) {
    return {
      error:
        "This auction is not configured correctly yet. Please contact the organiser.",
    };
  }

  return {
    data: {
      fullName,
      lastName,
      villageTown,
      contactNo,
      whatsappNo,
      bio,
      role: role.value,
      gender: gender.value,
      battingHand: battingHand.value,
      bowlingStyle: bowlingStyle.value,
      age: age.value,
      experience: experience.value ?? 0,
      specialization,
      customFields: custom.customFields,
      basePrice,
    },
  };
};

module.exports = {
  ROLES,
  GENDERS,
  BATTING_HANDS,
  BOWLING_STYLES,
  REGISTRATION_STATUSES,
  generateRegistrationToken,
  isValidRegistrationToken,
  getClosedReason,
  validatePublicPlayerInput,
};
