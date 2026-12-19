// Validator JSON Schema tối giản, chỉ dùng Node chuẩn. Hỗ trợ tập từ khoá dùng trong shared/catalog/schema:
// $ref nội bộ (#/$defs/...), type, const, enum, required, properties, additionalProperties, minProperties,
// maxProperties, items, minItems, maxItems, uniqueItems, minLength, maxLength, pattern, minimum, maximum,
// exclusiveMinimum, exclusiveMaximum, allOf, anyOf, oneOf, not.
// Trả về mảng chuỗi lỗi; rỗng là hợp lệ.

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function typeMatches(type, value) {
  switch (type) {
    case 'null': return value === null;
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'string': return typeof value === 'string';
    case 'array': return Array.isArray(value);
    case 'object': return isObject(value);
    default: return false;
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function resolvePointer(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error(`$ref không hỗ trợ: ${ref}`);
  let node = root;
  for (const raw of ref.slice(2).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !Object.hasOwn(node, key)) throw new Error(`$ref không tồn tại: ${ref}`);
    node = node[key];
  }
  return node;
}

function validateNode(root, schema, value, path, errors) {
  if (schema === true || schema === undefined) return;
  if (schema === false) {
    errors.push(`${path}: không được phép có giá trị`);
    return;
  }
  if (!isObject(schema)) throw new Error(`Schema tại ${path} không phải object`);
  if (schema.$ref) {
    validateNode(root, resolvePointer(root, schema.$ref), value, path, errors);
    return;
  }
  if (schema.allOf) for (const sub of schema.allOf) validateNode(root, sub, value, path, errors);
  if (schema.anyOf) {
    const branchErrors = schema.anyOf.map(sub => {
      const list = [];
      validateNode(root, sub, value, path, list);
      return list;
    });
    if (!branchErrors.some(list => list.length === 0)) {
      errors.push(`${path}: không khớp anyOf (${branchErrors.map(list => list[0]).join(' | ')})`);
    }
  }
  if (schema.oneOf) {
    const passing = schema.oneOf.filter(sub => {
      const list = [];
      validateNode(root, sub, value, path, list);
      return list.length === 0;
    });
    if (passing.length !== 1) errors.push(`${path}: phải khớp đúng một nhánh oneOf (khớp ${passing.length})`);
  }
  if (schema.not) {
    const list = [];
    validateNode(root, schema.not, value, path, list);
    if (list.length === 0) errors.push(`${path}: khớp nhánh bị cấm (not)`);
  }
  if (schema.const !== undefined && !same(value, schema.const)) {
    errors.push(`${path}: phải bằng ${JSON.stringify(schema.const)}, nhận ${JSON.stringify(value)}`);
  }
  if (schema.enum && !schema.enum.some(item => same(item, value))) {
    errors.push(`${path}: phải thuộc ${JSON.stringify(schema.enum)}, nhận ${JSON.stringify(value)}`);
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(type => typeMatches(type, value))) {
      errors.push(`${path}: sai kiểu (cần ${types.join('|')}, nhận ${value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value})`);
      return;
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: chuỗi ngắn hơn ${schema.minLength} ký tự`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${path}: chuỗi dài hơn ${schema.maxLength} ký tự`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) {
      errors.push(`${path}: không khớp mẫu ${schema.pattern}`);
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: nhỏ hơn ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: lớn hơn ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      errors.push(`${path}: phải lớn hơn ${schema.exclusiveMinimum}`);
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      errors.push(`${path}: phải nhỏ hơn ${schema.exclusiveMaximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: mảng ít hơn ${schema.minItems} phần tử`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: mảng nhiều hơn ${schema.maxItems} phần tử`);
    }
    if (schema.uniqueItems) {
      const seen = new Set();
      value.forEach((item, i) => {
        const key = JSON.stringify(item);
        if (seen.has(key)) errors.push(`${path}[${i}]: trùng phần tử ${key}`);
        seen.add(key);
      });
    }
    if (schema.items !== undefined) {
      value.forEach((item, i) => validateNode(root, schema.items, item, `${path}[${i}]`, errors));
    }
  }

  if (isObject(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      errors.push(`${path}: ít hơn ${schema.minProperties} trường`);
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      errors.push(`${path}: nhiều hơn ${schema.maxProperties} trường`);
    }
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) errors.push(`${path}: thiếu trường '${key}'`);
    }
    const props = schema.properties ?? {};
    for (const key of keys) {
      if (Object.hasOwn(props, key)) {
        validateNode(root, props[key], value[key], `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: trường lạ '${key}'`);
      } else if (isObject(schema.additionalProperties)) {
        validateNode(root, schema.additionalProperties, value[key], `${path}.${key}`, errors);
      }
    }
  }
}

export function validateSchema(schema, data) {
  const errors = [];
  validateNode(schema, schema, data, '$', errors);
  return errors;
}
