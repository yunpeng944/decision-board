/** Minimal JSON Schema (draft-07 subset) validator. Zero dependencies. */

export function validate(data, schema, path = '') {
  const errors = [];
  validateNode(data, schema, path, errors);
  return errors;
}

function validateNode(data, schema, path, errors) {
  if (!schema || typeof schema !== 'object') return;
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchType(data, t))) {
      errors.push({ path, error: `expected type ${types.join('|')}, got ${jsType(data)}` });
      return;
    }
  }
  if (schema.enum && !schema.enum.includes(data)) {
    errors.push({ path, error: `value ${JSON.stringify(data)} not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}]` });
  }
  if (schema.pattern && typeof data === 'string') {
    if (!new RegExp(schema.pattern).test(data)) {
      errors.push({ path, error: `value ${JSON.stringify(data)} does not match pattern /${schema.pattern}/` });
    }
  }
  if (schema.minimum != null && typeof data === 'number' && data < schema.minimum) {
    errors.push({ path, error: `value ${data} below minimum ${schema.minimum}` });
  }
  if (schema.maximum != null && typeof data === 'number' && data > schema.maximum) {
    errors.push({ path, error: `value ${data} above maximum ${schema.maximum}` });
  }
  if (schema.minLength != null && typeof data === 'string' && data.length < schema.minLength) {
    errors.push({ path, error: `string length ${data.length} below minLength ${schema.minLength}` });
  }
  if (schema.type === 'object' || (data && typeof data === 'object' && !Array.isArray(data))) {
    if (schema.required) {
      for (const key of schema.required) {
        if (data == null || !Object.prototype.hasOwnProperty.call(data, key)) {
          errors.push({ path: joinPath(path, key), error: 'required' });
        }
      }
    }
    if (schema.properties && data && typeof data === 'object') {
      for (const [key, sub] of Object.entries(schema.properties)) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          validateNode(data[key], sub, joinPath(path, key), errors);
        }
      }
    }
    if (schema.additionalProperties === false && data && typeof data === 'object') {
      const allowed = new Set(Object.keys(schema.properties || {}));
      for (const key of Object.keys(data)) {
        if (!allowed.has(key)) {
          errors.push({ path: joinPath(path, key), error: 'additional property not allowed' });
        }
      }
    }
  }
  if ((schema.type === 'array' || Array.isArray(data)) && schema.items && Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      validateNode(data[i], schema.items, joinPath(path, String(i)), errors);
    }
  }
}

function matchType(data, t) {
  if (t === 'string') return typeof data === 'string';
  if (t === 'number') return typeof data === 'number' && !Number.isNaN(data);
  if (t === 'integer') return typeof data === 'number' && Number.isInteger(data);
  if (t === 'boolean') return typeof data === 'boolean';
  if (t === 'null') return data === null;
  if (t === 'array') return Array.isArray(data);
  if (t === 'object') return data !== null && typeof data === 'object' && !Array.isArray(data);
  return false;
}

function jsType(data) {
  if (data === null) return 'null';
  if (Array.isArray(data)) return 'array';
  return typeof data;
}

function joinPath(parent, key) {
  return parent ? `${parent}/${key}` : key;
}
