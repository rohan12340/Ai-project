// Tiny JSON-schema validator (the subset the tool schemas use).
// No server-only imports: this module is shared with the browser.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TYPE_LABEL = { object: "an object", array: "an array", string: "a string", integer: "an integer", number: "a number", boolean: "true or false", null: "null" };

function check(schema, value, path, errors) {
  const where = path || "input";
  if (schema.enum && !schema.enum.includes(value)) { errors.push(`${where} must be one of: ${schema.enum.join(", ")}.`); return; }
  if (Array.isArray(schema.type)) {
    // Accept if any listed type matches; report the first matching type's constraint errors otherwise.
    let firstErrors = null;
    for (const type of schema.type) {
      if (type === "null") { if (value === null) return; continue; }
      const sub = [];
      check({ ...schema, type }, value, path, sub);
      if (!sub.length) return;
      if (!firstErrors) firstErrors = sub;
    }
    if (firstErrors && schema.type.length === 1) { errors.push(...firstErrors); return; }
    errors.push(`${where} must be ${schema.type.map((t) => TYPE_LABEL[t] || t).join(" or ")}.`);
    return;
  }
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) { errors.push(`${where} must be an object.`); return; }
      for (const key of schema.required || []) if (value[key] === undefined || value[key] === null) errors.push(`${path ? `${path}.` : ""}${key} is required.`);
      for (const [key, v] of Object.entries(value)) {
        const sub = schema.properties?.[key];
        if (!sub) { if (schema.additionalProperties === false) errors.push(`${path ? `${path}.` : ""}${key} is not allowed.`); continue; }
        if (v !== undefined && v !== null) check(sub, v, path ? `${path}.${key}` : key, errors);
      }
      return;
    }
    case "array":
      if (!Array.isArray(value)) { errors.push(`${where} must be an array.`); return; }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${where} can have at most ${schema.maxItems} items.`);
      value.forEach((v, i) => check(schema.items || {}, v, `${where}[${i}]`, errors));
      return;
    case "string":
      if (typeof value !== "string") { errors.push(`${where} must be a string.`); return; }
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) errors.push(`${where} must be at least ${schema.minLength} characters.`);
      if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${where} must be at most ${schema.maxLength} characters.`);
      if (schema.format === "date" && (!DATE.test(value) || Number.isNaN(Date.parse(value)))) errors.push(`${where} must be a date like 2026-12-31.`);
      return;
    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isInteger(value))) { errors.push(`${where} must be ${schema.type === "integer" ? "an integer" : "a number"}.`); return; }
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${where} must be at least ${schema.minimum}.`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${where} must be at most ${schema.maximum}.`);
      return;
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${where} must be true or false.`);
      return;
    default:
  }
}

/** Returns a list of error strings (empty when valid). */
export function validateInput(schema, value) {
  const errors = [];
  check(schema, value, "", errors);
  return errors;
}
