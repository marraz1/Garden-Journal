var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// node_modules/zod/v4/core/util.js
var util_exports = {};
__export(util_exports, {
  BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES,
  CONSTANT_CATCH: () => CONSTANT_CATCH,
  Class: () => Class,
  NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
  aborted: () => aborted,
  allowsEval: () => allowsEval,
  assert: () => assert,
  assertEqual: () => assertEqual,
  assertIs: () => assertIs,
  assertNever: () => assertNever,
  assertNotEqual: () => assertNotEqual,
  assignProp: () => assignProp,
  attachSchema: () => attachSchema,
  base64ToUint8Array: () => base64ToUint8Array,
  base64urlToUint8Array: () => base64urlToUint8Array,
  cached: () => cached,
  captureStackTrace: () => captureStackTrace,
  cleanEnum: () => cleanEnum,
  cleanRegex: () => cleanRegex,
  clone: () => clone,
  cloneDef: () => cloneDef,
  codePointLength: () => codePointLength,
  constantCatch: () => constantCatch,
  createTransparentProxy: () => createTransparentProxy,
  defineLazy: () => defineLazy,
  defineLazyInternal: () => defineLazyInternal,
  derived: () => derived,
  esc: () => esc,
  escapeRegex: () => escapeRegex,
  explicitlyAborted: () => explicitlyAborted,
  extend: () => extend,
  finalizeIssue: () => finalizeIssue,
  floatSafeRemainder: () => floatSafeRemainder,
  getElementAtPath: () => getElementAtPath,
  getEnumValues: () => getEnumValues,
  getLengthableOrigin: () => getLengthableOrigin,
  getParsedType: () => getParsedType,
  getSizableOrigin: () => getSizableOrigin,
  hexToUint8Array: () => hexToUint8Array,
  hide: () => hide,
  installLazyProp: () => installLazyProp,
  isObject: () => isObject,
  isPlainObject: () => isPlainObject,
  issue: () => issue,
  joinValues: () => joinValues,
  jsonStringifyReplacer: () => jsonStringifyReplacer,
  members: () => members,
  merge: () => merge,
  mergeDefs: () => mergeDefs,
  normalizeParams: () => normalizeParams,
  nullish: () => nullish,
  numKeys: () => numKeys,
  objectClone: () => objectClone,
  omit: () => omit,
  optionalKeys: () => optionalKeys,
  own: () => own,
  parsedType: () => parsedType,
  partial: () => partial,
  pick: () => pick,
  prefixIssues: () => prefixIssues,
  primitiveTypes: () => primitiveTypes,
  promiseAllObject: () => promiseAllObject,
  propertyKeyTypes: () => propertyKeyTypes,
  randomString: () => randomString,
  rawShape: () => rawShape,
  required: () => required,
  safeExtend: () => safeExtend,
  shallowClone: () => shallowClone,
  sizeCaps: () => sizeCaps,
  slugify: () => slugify,
  stringifyPrimitive: () => stringifyPrimitive,
  toZod: () => toZod,
  uint8ArrayToBase64: () => uint8ArrayToBase64,
  uint8ArrayToBase64url: () => uint8ArrayToBase64url,
  uint8ArrayToHex: () => uint8ArrayToHex,
  unwrapMessage: () => unwrapMessage
});
function assertEqual(val) {
  return val;
}
function assertNotEqual(val) {
  return val;
}
function toZod() {
  return (schema) => schema;
}
function assertIs(_arg) {
}
function assertNever(_x) {
  throw new Error("Unexpected value in exhaustive check");
}
function assert(_) {
}
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
var Cached = class {
  constructor(getter) {
    this._getter = getter;
    this._value = void 0;
  }
  get value() {
    const getter = this._getter;
    if (getter !== void 0) {
      this._value = getter();
      this._getter = void 0;
    }
    return this._value;
  }
};
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
var EVALUATING = /* @__PURE__ */ Symbol("evaluating");
function defineLazy(object, key, getter) {
  let value = void 0;
  Object.defineProperty(object, key, {
    get() {
      if (value === EVALUATING) {
        return void 0;
      }
      if (value === void 0) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object, key, {
        value: v
        // configurable: true,
      });
    },
    configurable: true
  });
}
function objectClone(obj) {
  return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function rawShape(def) {
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  return desc?.get ? desc.get.raw : desc?.value;
}
function sourceShape(schema) {
  return rawShape(schema._zod.def) ?? schema._zod.def.shape;
}
function deferProp(target, key, getter) {
  Object.defineProperty(target, key, {
    get() {
      const value = getter();
      assignProp(this, key, value);
      return value;
    },
    enumerable: true,
    configurable: true
  });
}
function putProp(target, key, value) {
  if (key in target)
    assignProp(target, key, value);
  else
    target[key] = value;
}
function mirrorShape(target, source, keys, wrap) {
  const raw = sourceShape(source);
  for (const key of keys) {
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (!desc.enumerable)
      continue;
    if (desc.get) {
      deferProp(target, key, () => {
        const value = source._zod.def.shape[key];
        return wrap ? wrap(value, key) : value;
      });
    } else
      putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
  }
}
function mirrorProps(target, source) {
  for (const key of Reflect.ownKeys(source)) {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (!desc.enumerable)
      continue;
    if (desc.get)
      deferProp(target, key, () => source[key]);
    else
      putProp(target, key, desc.value);
  }
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function cloneDef(schema) {
  return mergeDefs(schema._zod.def);
}
function getElementAtPath(obj, path) {
  if (!path)
    return obj;
  return path.reduce((acc, key) => acc?.[key], obj);
}
function promiseAllObject(promisesObj) {
  const keys = Object.keys(promisesObj);
  const promises = keys.map((key) => promisesObj[key]);
  return Promise.all(promises).then((results) => {
    const resolvedObj = {};
    for (let i = 0; i < keys.length; i++) {
      resolvedObj[keys[i]] = results[i];
    }
    return resolvedObj;
  });
}
function randomString(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let str = "";
  for (let i = 0; i < length; i++) {
    str += chars[Math.floor(Math.random() * chars.length)];
  }
  return str;
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
function numKeys(data) {
  let keyCount = 0;
  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      keyCount++;
    }
  }
  return keyCount;
}
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(data) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    case "object":
      if (Array.isArray(data)) {
        return "array";
      }
      if (data === null) {
        return "null";
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return "promise";
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return "map";
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return "set";
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return "date";
      }
      if (typeof File !== "undefined" && data instanceof File) {
        return "file";
      }
      return "object";
    default:
      throw new Error(`Unknown data type: ${t}`);
  }
};
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
var primitiveTypes = /* @__PURE__ */ new Set([
  "string",
  "number",
  "bigint",
  "boolean",
  "symbol",
  "undefined"
]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function createTransparentProxy(getter) {
  let target;
  return new Proxy({}, {
    get(_, prop, receiver) {
      target ?? (target = getter());
      return Reflect.get(target, prop, receiver);
    },
    set(_, prop, value, receiver) {
      target ?? (target = getter());
      return Reflect.set(target, prop, value, receiver);
    },
    has(_, prop) {
      target ?? (target = getter());
      return Reflect.has(target, prop);
    },
    deleteProperty(_, prop) {
      target ?? (target = getter());
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys(_) {
      target ?? (target = getter());
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(_, prop) {
      target ?? (target = getter());
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    defineProperty(_, prop, descriptor) {
      target ?? (target = getter());
      return Reflect.defineProperty(target, prop, descriptor);
    }
  });
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
var BIGINT_FORMAT_RANGES = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const newShape = {};
  mirrorShape(newShape, schema, maskedKeys(schema, mask));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function maskedKeys(schema, mask) {
  const raw = sourceShape(schema);
  const keys = [];
  for (const key of Reflect.ownKeys(mask)) {
    if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
      throw new Error(`Unrecognized key: "${String(key)}"`);
    }
    if (mask[key])
      keys.push(key);
  }
  return keys;
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const omitted = new Set(maskedKeys(schema, mask));
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = sourceShape(schema);
    for (const key of Reflect.ownKeys(shape)) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function extended(schema, shape) {
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
  mirrorProps(newShape, shape);
  return newShape;
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function merge(a, b) {
  if (!b?._zod?.def) {
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  }
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const newShape = {};
  mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a)));
  mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
  const def = mergeDefs(a._zod.def, {
    shape: newShape,
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class2, schema, mask, name = "partial") {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
  }
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class2 && ((value, key) => selected && !selected.has(key) ? value : new Class2({ type: "optional", innerType: value })));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
}
function required(Class2, schema, mask) {
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => (
    // overwrite with non-optional
    selected && !selected.has(key) ? value : new Class2({ type: "nonoptional", innerType: value })
  ));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a3;
    (_a3 = iss).path ?? (_a3.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message2) {
  return typeof message2 === "string" ? message2 : message2?.message;
}
function sizeCaps(defChecks) {
  const caps = [];
  for (const ch of defChecks ?? []) {
    const d = ch._zod.def;
    if (!/_(length|size)$|_equals$/.test(d.check))
      break;
    const max = d.maximum ?? d.length ?? d.size;
    if (max >= 0)
      caps.push([max, ch]);
  }
  return caps;
}
function attachSchema(issues, start, inst) {
  var _a3;
  for (let i = start; i < issues.length; i++) {
    (_a3 = issues[i]).schema ?? (_a3.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config2) {
  var _a3;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a3 = iss).schema ?? (_a3.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
  const message2 = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message2;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
function getSizableOrigin(input) {
  if (input instanceof Set)
    return "set";
  if (input instanceof Map)
    return "map";
  if (input instanceof File)
    return "file";
  return "unknown";
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function cleanEnum(obj) {
  return Object.entries(obj).filter(([k, _]) => {
    return Number.isNaN(Number.parseInt(k, 10));
  }).map((el) => el[1]);
}
function base64ToUint8Array(base642) {
  const binaryString = atob(base642);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}
function uint8ArrayToBase64(bytes) {
  let binaryString = "";
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}
function base64urlToUint8Array(base64url2) {
  const base642 = base64url2.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - base642.length % 4) % 4);
  return base64ToUint8Array(base642 + padding);
}
function uint8ArrayToBase64url(bytes) {
  return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function hexToUint8Array(hex) {
  const cleanHex = hex.replace(/^0x/, "");
  if (cleanHex.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return bytes;
}
function uint8ArrayToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
var Class = class {
  constructor(..._args) {
  }
};
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
// @__NO_SIDE_EFFECTS__
function derived(computes, table) {
  for (const key in computes) {
    const compute = computes[key];
    Object.defineProperty(table, key, {
      configurable: true,
      enumerable: true,
      get() {
        return own(this, key, compute(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  return table;
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? void 0 : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return void 0;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}
var CONSTANT_CATCH = "~constantCatch";
function constantCatch(value) {
  const fn = () => value;
  fn[CONSTANT_CATCH] = true;
  return fn;
}

// node_modules/zod/v4/core/core.js
var _a;
var _zodDesc = { value: void 0, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition();
      }
      try {
        return new Definition();
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition();
}
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer3, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = /* @__PURE__ */ new Set();
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = void 0;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer3(inst, def);
    if (initialized) {
      const own2 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own2;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own2;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto2 = _.prototype;
    for (const k in proto2) {
      if (!Object.prototype.hasOwnProperty.call(proto2, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto2[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = void 0;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $ZodAsyncError = class extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
};
var $ZodEncodeError = class extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
};
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: void 0, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = void 0;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, void 0, {
  Parent: Error
});
function node(obj, key, make) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
    } else {
      obj[key] = make();
    }
  }
  return obj[key];
}
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error3, path = []) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else {
        const fullpath = [...path, ...issue2.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue2));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (el === "_errors") {
              if (terminal)
                curr._errors.push(mapper(issue2));
              i++;
              continue;
            }
            if (!Object.prototype.hasOwnProperty.call(curr, el)) {
              Object.defineProperty(curr, el, {
                value: { _errors: [] },
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
            const node2 = curr[el];
            if (terminal) {
              node2._errors.push(mapper(issue2));
            }
            curr = node2;
            i++;
          }
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}

// node_modules/zod/v4/core/parse.js
function finalizeParams(callee, params) {
  return { callee: params?.callee ?? callee, Err: params?.Err };
}
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result.issues.length) {
      const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    if (result.issues.length) {
      const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
function failure(Err, issues, ctx) {
  let error2;
  return {
    success: false,
    get error() {
      if (!error2) {
        error2 = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
        issues = void 0;
        ctx = void 0;
      }
      return error2;
    },
    set error(e) {
      error2 = e;
      issues = void 0;
      ctx = void 0;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
var COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
var COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
var validate = ((schema, value, _ctx) => {
  const validator = schema._zod.bag.validator;
  if (validator !== void 0) {
    if (validator(value) !== COMPILE_INVALID)
      return true;
    if (validator.definite === true && _ctx === void 0)
      return false;
  }
  return validateFallback(schema, value, _ctx);
});
function validateFallback(schema, value, _ctx) {
  const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
  const fallbackRun = schema._zod.bag.fallbackRun;
  let result;
  if (fallbackRun) {
    ctx[COMPILE_FALLBACK] = true;
    result = fallbackRun({ value, issues: [] }, ctx);
  } else {
    result = schema._zod.run({ value, issues: [] }, ctx);
  }
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length === 0;
}
var validateAsync = async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length === 0;
};
var _encode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return parse2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    return parse2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _encodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};

// node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
function nanoidOfLength(length) {
  return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
}
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version2) => {
  if (!version2)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
function anchor(source) {
  return new RegExp(`^${source}$`);
}
var date = /* @__PURE__ */ anchor(dateSource);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const opts = ["Z"];
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`;
  const timeRegex2 = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
  return new RegExp(`^${dateSource}T(?:${timeRegex2})$`);
}
var anyString = /^[\s\S]{0,}$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a3;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a3 = inst._zod).onattach ?? (_a3.onattach = []);
});
var _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== void 0;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? (
      // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
      def.value !== BigInt(0) && payload.value % def.value === BigInt(0)
    ) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a3, _b;
  $ZodCheck.init(inst, def);
  if (def.pattern)
    (_a3 = inst._zod).check ?? (_a3.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {
    });
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// node_modules/zod/v4/core/doc.js
var Doc = class {
  constructor(args = [], closed = {}) {
    this.content = [];
    this.indent = 0;
    this.args = args;
    this.closed = closed;
  }
  // the compiler catches a child's throw and keeps writing into this doc, so the indent has to unwind with it
  indented(fn) {
    this.indent += 1;
    try {
      fn(this);
    } finally {
      this.indent -= 1;
    }
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split("\n").filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const content = this?.content ?? [``];
    const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join("\n")}
};`);
    return factory(...Object.values(this.closed));
  }
};

// node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 7
};

// node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a3;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks2, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result.then((result2) => runChecks(result2, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
async function validateAsync2(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {
      }
      return validateAsync2(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === void 0)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var URL_BAD_FORMAT = 1;
var URL_UNPARSEABLE = 2;
function canParseURL(input) {
  try {
    if (typeof URL !== "undefined" && typeof URL.canParse === "function")
      return URL.canParse(input);
    new URL(input);
    return true;
  } catch {
    return false;
  }
}
function validateURL(trimmed, def) {
  if (!("normalize" in def) && !("hostname" in def) && !("protocol" in def)) {
    return canParseURL(trimmed) || URL_UNPARSEABLE;
  }
  return parseURLObject(trimmed, def);
}
function parseURLObject(trimmed, def) {
  if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
    return URL_BAD_FORMAT;
  }
  try {
    if (typeof URL !== "undefined") {
      const URLStatic = URL;
      if (typeof URLStatic.parse === "function")
        return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
    }
    return new URL(trimmed);
  } catch {
    return URL_UNPARSEABLE;
  }
}
var asciiTabOrNewline = /[\t\n\r]/g;
function stripTabAndNewline(value) {
  return value.replace(asciiTabOrNewline, "");
}
function urlHostnameOk(url, hostname) {
  hostname.lastIndex = 0;
  return hostname.test(url.hostname);
}
function urlProtocolOk(url, protocol) {
  protocol.lastIndex = 0;
  return protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol);
}
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url = validateURL(trimmed, def);
      if (url === URL_BAD_FORMAT) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url === URL_UNPARSEABLE) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url === true) {
        payload.value = stripTabAndNewline(trimmed);
        return;
      }
      if (def.hostname && !urlHostnameOk(url, def.hostname)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid hostname",
          pattern: def.hostname.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      if (def.protocol && !urlProtocolOk(url, def.protocol)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid protocol",
          pattern: def.protocol.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      payload.value = def.normalize ? url.href : stripTabAndNewline(trimmed);
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  if (def.length !== void 0 && (!Number.isInteger(def.length) || def.length < 1))
    throw new Error(`Invalid nanoid length: ${def.length}`);
  def.pattern ?? (def.pattern = def.length === void 0 ? nanoid : nanoidOfLength(def.length));
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
});
var ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
function isValidIPv6(value) {
  if (!ipv6Alphabet.test(value))
    return false;
  return canParseURL(`http://[${value}]`);
}
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidIPv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
function isValidCIDRv6(value) {
  const parts = value.split("/");
  if (parts.length !== 2)
    return false;
  const [address, prefix] = parts;
  if (!prefix)
    return false;
  const prefixNum = Number(prefix);
  if (`${prefixNum}` !== prefix)
    return false;
  if (prefixNum < 0 || prefixNum > 128)
    return false;
  return isValidIPv6(address);
}
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidCIDRv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64Charset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var base64urlCharset = /^[A-Za-z0-9_-]*$/;
function isValidBase64URL(data) {
  if (!base64urlCharset.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64urlCharset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function capSize(inst, size) {
  const caps = sizeCaps(inst._zod.def.checks);
  if (!caps.length)
    return;
  const cap = Math.min(...caps.map((c) => c[0]));
  const parse2 = inst._zod.parse;
  inst._zod.parse = (payload, ctx) => {
    const n = size(payload.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload)) {
          const start = payload.issues.length;
          ch._zod.check(payload);
          payload.issues[start].continue = false;
          attachSchema(payload.issues, start, inst);
          return payload;
        }
      }
    }
    return parse2(payload, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
        if (abortEarly && result.issues.length !== 0 && aborted(result))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
  capSize(inst, arraySize);
});
function handlePropertyResult(result, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key]
      });
    }
    return;
  }
  if (result.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key] = void 0;
    }
  } else {
    final.value[key] = result.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get.raw = newSh;
      return newSh;
    };
    get.raw = sh;
    Object.defineProperty(def, "shape", { get });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, /* @__PURE__ */ new Set());
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== void 0)
          propValues[key].add(void 0);
      }
    }
    return propValues;
  });
  const isObject3 = isObject;
  const catchall = def.catchall;
  let value;
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject3(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const memo2 = globalConfig.memoizer;
  const generateFastpass = (shape) => {
    const normalized = _normalized.value;
    const syms = normalized.symbolKeys;
    const doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms });
    const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    const prefixStr = (id4, k) => `
          let ${id4}_ab = false;
          for (let i = 0; i < ${id4}.issues.length; i++) {
            const iss = ${id4}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id4}_ab = true;
          }
          if (${id4}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
    doc.write(`const input = payload.value;`);
    const ids = /* @__PURE__ */ Object.create(null);
    let counter = 0;
    for (const key of normalized.allKeys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(memo2 ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
    for (const key of normalized.allKeys) {
      if (key === "__proto__")
        continue;
      const id4 = ids[key];
      const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
      const isPresent = `${k} in input`;
      const schema = shape[key];
      const optin = schema?._zod?.optin;
      const isOptionalIn = optin !== void 0;
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id4} = ${parseStr(k)};`);
      if (isOptionalIn && isOptionalOut) {
        const assign = optin === "optional" ? `${id4}_present` : `${id4}.value !== undefined || ${id4}_present`;
        doc.write(`
        const ${id4}_present = ${isPresent};
        if (!${id4}.issues.length || ${id4}_present) {
          if (${id4}.issues.length) {${prefixStr(id4, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id4}.value;
          }
        }

      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id4}_present = ${isPresent};
        if (${id4}.issues.length) {${prefixStr(id4, k)}
        }
        if (!${id4}_present && !${id4}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id4}_present) {
          newResult[${k}] = ${id4}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id4}.issues.length) {${prefixStr(id4, k)}
        }
      `);
        if (optin === "defaulted") {
          doc.write(`newResult[${k}] = ${id4}.value;`);
        } else {
          doc.write(`
        if (${id4}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id4}.value;
        }
      `);
        }
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    return doc.compile();
  };
  let fastpass;
  const isObject3 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject3(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns2 = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns2.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload, inst, ctx);
    });
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left2, right2]) => {
        return handleIntersectionResults(payload, left2, right2);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
      delete newObj.__proto__;
    for (const key of sharedKeys) {
      if (key === "__proto__")
        continue;
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = /* @__PURE__ */ new Map();
  let unrecIssue;
  const keyIssues = /* @__PURE__ */ new Map();
  const collect = (iss, side) => {
    let keys;
    if (iss.code === "unrecognized_keys" && !iss.path?.length) {
      unrecIssue ?? (unrecIssue = iss);
      keys = iss.keys;
    } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
      const k = String(iss.path[0]);
      if (!keyIssues.has(k))
        keyIssues.set(k, iss);
      keys = [k];
    } else {
      return false;
    }
    for (const k of keys) {
      if (!unrecKeys.has(k))
        unrecKeys.set(k, {});
      unrecKeys.get(k)[side] = true;
    }
    return true;
  };
  for (const iss of left.issues) {
    if (!collect(iss, "l"))
      result.issues.push(iss);
  }
  for (const iss of right.issues) {
    if (!collect(iss, "r"))
      result.issues.push(iss);
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length) {
    const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
    if (aggregated.length)
      result.issues.push({ ...unrecIssue, keys: aggregated });
    for (const k of bothKeys) {
      if (!aggregated.includes(k) && keyIssues.has(k))
        result.issues.push(keyIssues.get(k));
    }
  }
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    if (aborted(result))
      return result;
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  defineLazyInternal(inst, "pattern", (zod) => {
    const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
    return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  globalConfig.memoizer?.guard(inst);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError();
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(payload, result) {
  payload.value = result.issues.length ? void 0 : result.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise)
        return result.then((result2) => handleOptionalResult(payload, result2));
      return handleOptionalResult(payload, result);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleDefaultResult(result2, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => {
    const v = zod.def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleNonOptionalResult(result2, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handleCatchResult(payload, result, def, ctx) {
  if (!result.issues.length) {
    payload.value = result.value;
    if (result.memo)
      payload.memo = true;
    return payload;
  }
  payload.value = def.catchValue({
    ...result,
    value: payload.value,
    error: {
      issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
    },
    input: payload.value
  });
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleCatchResult(payload, result2, def, ctx));
    }
    return handleCatchResult(payload, result, def, ctx);
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right2) => handlePipeResult(right2, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left2) => handlePipeResult(left2, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  if (!payload.memo)
    payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r2) => handleRefineResult(r2, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}

// node_modules/zod/v4/core/memoizer.js
var $ZodCyclicError = class extends Error {
  constructor() {
    super(`Cannot parse a reference cycle that closes through a transform`);
    this.name = "ZodCyclicError";
  }
};
var STATE = "~memo";
var NO_ISSUES = [];
function isRef(value) {
  return value !== null && typeof value === "object";
}
function cloneIssues(issues) {
  return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
}
var recursive = /* @__PURE__ */ new WeakMap();
var NONE = 0;
var ASSUMED = 1;
var PROVEN = 2;
function isRecursive(inst, stack, resolve) {
  const cached2 = recursive.get(inst);
  if (cached2 !== void 0)
    return cached2 ? PROVEN : NONE;
  if (stack.has(inst))
    return PROVEN;
  stack.add(inst);
  let result = NONE;
  const check = (child) => {
    if (result !== PROVEN && child?._zod) {
      const answer = isRecursive(child, stack, resolve);
      if (answer > result)
        result = answer;
    }
  };
  const shape = (sh, spread) => {
    let answer = NONE;
    for (const key of Reflect.ownKeys(sh)) {
      const desc = Object.getOwnPropertyDescriptor(sh, key);
      if (spread && !desc.enumerable)
        continue;
      const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve) : NONE;
      if (child > answer)
        answer = child;
    }
    return answer;
  };
  const merge2 = (answer) => {
    if (answer > result)
      result = answer;
  };
  const def = inst._zod.def;
  const kind = def.type;
  switch (kind) {
    case "object": {
      const raw = rawShape(def);
      merge2(raw ? shape(raw, true) : ASSUMED);
      check(def.catchall);
      break;
    }
    case "array":
      check(def.element);
      break;
    case "tuple":
      for (const el of def.items)
        check(el);
      check(def.rest);
      break;
    case "record":
    case "map":
      check(def.keyType);
      check(def.valueType);
      break;
    case "set":
      check(def.valueType);
      break;
    case "union":
      for (const el of def.options)
        check(el);
      break;
    case "intersection":
      check(def.left);
      check(def.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      check(def.innerType);
      break;
    case "pipe":
      check(def.in);
      check(def.out);
      break;
    case "function":
      check(def.input);
      check(def.output);
      break;
    // `$ZodLazy` caches its inner on the def, so a resolved edge is followed exactly
    case "lazy": {
      const inner = def._cachedInner ?? (resolve ? inst._zod.innerType : void 0);
      merge2(inner ? isRecursive(inner, stack, false) : ASSUMED);
      break;
    }
    // a leaf by choice: `parts` are regex fragments, not data positions
    case "template_literal":
    // leaves
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default: {
      kind;
      for (const key in def) {
        const desc = Object.getOwnPropertyDescriptor(def, key);
        if (!desc || desc.get)
          continue;
        const value = desc.value;
        if (!value || typeof value !== "object")
          continue;
        if (value._zod)
          check(value);
        else if (Array.isArray(value))
          for (const el of value)
            check(el);
      }
    }
  }
  stack.delete(inst);
  return settle(inst, result);
}
function settle(inst, answer) {
  if (answer !== ASSUMED)
    recursive.set(inst, answer === PROVEN);
  return answer;
}
function bucketFor(state, inst) {
  let bucket = state.buckets.get(inst);
  if (!bucket) {
    bucket = /* @__PURE__ */ new WeakMap();
    state.buckets.set(inst, bucket);
  }
  return bucket;
}
var handoff;
var open = [];
var memo = {
  alloc(_inst, payload, empty) {
    const bucket = handoff;
    if (!bucket)
      return empty;
    handoff = void 0;
    const entry = { value: empty, issues: null };
    bucket.set(payload.value, entry);
    open.push(entry);
    return empty;
  },
  guard(inst) {
    var _a3;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
          throw new $ZodCyclicError();
        return base(payload, ctx);
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  },
  attach(inst) {
    var _a3;
    let isRecursiveInst;
    let rechecked = false;
    let lastCtx;
    let lastBucket;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (isRecursiveInst === void 0) {
          const walked = isRecursive(inst, /* @__PURE__ */ new Set(), false);
          if (walked === NONE) {
            inst._zod.parse = base;
            if (inst._zod.run === wrapped)
              inst._zod.run = base;
            return base(payload, ctx);
          }
          if (walked === PROVEN || rechecked)
            isRecursiveInst = true;
          else
            rechecked = true;
        }
        const input = payload.value;
        if (!isRef(input))
          return base(payload, ctx);
        let state = ctx[STATE];
        if (!state) {
          state = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 };
          ctx[STATE] = state;
        }
        let bucket;
        if (lastCtx === ctx) {
          bucket = lastBucket;
        } else {
          bucket = bucketFor(state, inst);
          lastCtx = ctx;
          lastBucket = bucket;
        }
        const hit = bucket.get(input);
        if (hit) {
          payload.value = hit.value;
          if (hit.issues) {
            if (hit.issues.length)
              payload.issues.push(...cloneIssues(hit.issues));
          } else {
            payload.memo = true;
            state.backEdges ?? (state.backEdges = /* @__PURE__ */ new WeakSet());
            state.backEdges.add(hit.value);
          }
          return payload;
        }
        handoff = bucket;
        const depth = open.length;
        const result = base(payload, ctx);
        handoff = void 0;
        const entry = open.length > depth ? open.pop() : void 0;
        if (result instanceof Promise) {
          return result.then((r) => {
            if (entry)
              entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
            return r;
          });
        }
        if (entry)
          entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
        return result;
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  }
};
function memoizer() {
  return memo;
}
function isBackEdge(ctx, value) {
  const backEdges = ctx[STATE]?.backEdges;
  return backEdges !== void 0 && isRef(value) && backEdges.has(value);
}

// node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    currency_code: "currency code",
    credit_card: "credit card number",
    iban: "IBAN",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  function getTypeName(type, input) {
    if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
      return String(input);
    }
    return TypeDictionary[type] ?? type;
  }
  return (issue2) => {
    switch (issue2.code) {
      case "invalid_type": {
        const expected = getTypeName(issue2.expected);
        const receivedType = parsedType(issue2.input);
        const received = getTypeName(receivedType, issue2.input);
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue2.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
      case "too_big": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
        const sizing = getSizing(issue2.origin);
        if (sizing)
          return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
        const sizing = getSizing(issue2.origin);
        if (sizing) {
          return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue2;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue2.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue2.origin}`;
      case "invalid_union":
        if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
          const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        if (issue2.inclusive === false) {
          return "Invalid input: more than one option matched";
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue2.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}

// node_modules/zod/v4/core/registries.js
var _a2;
var $ZodRegistry = class {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
  }
  add(schema, ..._meta) {
    const meta2 = _meta[0];
    this._map.set(schema, meta2);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.set(meta2.id, schema);
    }
    return this;
  }
  clear() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
    return this;
  }
  remove(schema) {
    const meta2 = this._map.get(schema);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.delete(meta2.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : void 0;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
};
function registry() {
  return new $ZodRegistry();
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;

// node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
// @__NO_SIDE_EFFECTS__
function _string(Class2, params) {
  return new Class2(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _email(Class2, params) {
  return new Class2({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _guid(Class2, params) {
  return new Class2({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv7(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _url(Class2, params) {
  return new Class2({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _emoji2(Class2, params) {
  return new Class2({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _nanoid(Class2, params) {
  return new Class2({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid2(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ulid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _xid(Class2, params) {
  return new Class2({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ksuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64url(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _e164(Class2, params) {
  return new Class2({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _jwt(Class2, params) {
  return new Class2({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDateTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDate(Class2, params) {
  return new Class2({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDuration(Class2, params) {
  return new Class2({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _number(Class2, params) {
  return new Class2(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _int(Class2, params) {
  return new Class2({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class2, params) {
  return new Class2({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class2) {
  return new Class2({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class2, params) {
  return new Class2({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
// @__NO_SIDE_EFFECTS__
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
// @__NO_SIDE_EFFECTS__
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
// @__NO_SIDE_EFFECTS__
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
// @__NO_SIDE_EFFECTS__
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
// @__NO_SIDE_EFFECTS__
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
// @__NO_SIDE_EFFECTS__
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
// @__NO_SIDE_EFFECTS__
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
// @__NO_SIDE_EFFECTS__
function _normalize(form) {
  return /* @__PURE__ */ _overwrite((input) => input.normalize(form));
}
// @__NO_SIDE_EFFECTS__
function _trim() {
  return /* @__PURE__ */ _overwrite((input) => input.trim());
}
// @__NO_SIDE_EFFECTS__
function _toLowerCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function _toUpperCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function _slugify() {
  return /* @__PURE__ */ _overwrite((input) => slugify(input));
}
// @__NO_SIDE_EFFECTS__
function _array(Class2, element, params) {
  return new Class2({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _refine(Class2, fn, _params) {
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _superRefine(fn, params) {
  const ch = /* @__PURE__ */ _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}

// node_modules/zod/v4/core/to-json-schema.js
function assignProps(target, ...sources) {
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (Object.prototype.propertyIsEnumerable.call(source, key)) {
        assignProp(target, key, source[key]);
      }
    }
  }
  return target;
}
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {
    }),
    io: params?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    sharedDefsExtractedFor: void 0,
    sharedEmitDoneFor: void 0,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: params?.external ?? void 0
  };
}
function handleUnrepresentable(schema, ctx, json, params, message2) {
  const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message: message2 }) : ctx.unrepresentable;
  if (result === "any")
    return false;
  if (result === void 0 || result === "throw")
    throw new Error(message2);
  Object.assign(json, result);
  return true;
}
function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a3;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
  ctx.seen.set(schema, result);
  ctx.sharedDefsExtractedFor = void 0;
  ctx.sharedEmitDoneFor = void 0;
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      processSchema(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta2 = ctx.metadataRegistry.get(schema);
  if (meta2)
    assignProps(result.schema, meta2);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a3 = result.schema).default ?? (_a3.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function encodeJSONPointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
    return;
  const idToSchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.entries()) {
    const id4 = ctx.metadataRegistry.get(entry[0])?.id;
    if (id4) {
      const existing = idToSchema.get(id4);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id4}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id4, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id5) => id5);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id4 = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id4;
      return { defId: id4, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id4)}` };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    if (entry[1] === root && !entry[1].schema.id) {
      return { ref: uriPrefix };
    }
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema2 = seen.schema;
    for (const key in schema2) {
      delete schema2[key];
    }
    schema2.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id4 = ctx.metadataRegistry.get(entry[0])?.id;
    if (id4) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
      }
    }
  }
  if (ctx.external)
    ctx.sharedDefsExtractedFor = ctx.external;
}
function compactTypeUnion(schema) {
  const options = schema.anyOf;
  if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0)
    return;
  const types = [];
  for (const option of options) {
    if (!option || typeof option !== "object")
      return;
    compactTypeUnion(option);
    const keys = Object.keys(option);
    if (keys.length !== 1 || keys[0] !== "type")
      return;
    const type = option.type;
    for (const member of Array.isArray(type) ? type : [type]) {
      if (typeof member !== "string")
        return;
      if (!types.includes(member))
        types.push(member);
    }
  }
  delete schema.anyOf;
  schema.type = types.length === 1 ? types[0] : types;
}
var FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
var UNION_KEYS = ["oneOf", "anyOf"];
function undeclaredConstraint(member) {
  const extra = member.additionalProperties;
  if (extra === void 0 || extra === false || typeof extra !== "object" || extra === null)
    return null;
  return Object.keys(extra).length ? extra : null;
}
function foldObjects(members2) {
  const objects = [];
  for (const member of members2) {
    if (typeof member !== "object" || member.type !== "object")
      return null;
    for (const key in member) {
      if (!FOLDABLE_KEYS.has(key))
        return null;
    }
    objects.push(member);
  }
  const properties = {};
  const required3 = /* @__PURE__ */ new Set();
  for (const object of objects) {
    for (const key in object.properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key))
        continue;
      const parts = [];
      for (const other of objects) {
        const part = other.properties?.[key] ?? undeclaredConstraint(other);
        if (part === null || part === void 0)
          continue;
        if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
          parts.push(part);
      }
      const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
      assignProp(properties, key, merged);
    }
    for (const key of object.required ?? [])
      required3.add(key);
  }
  const folded = { type: "object", properties };
  if (required3.size)
    folded.required = [...required3];
  if (objects.every((object) => object.additionalProperties === false)) {
    folded.additionalProperties = false;
  } else {
    const constraints = [];
    for (const object of objects) {
      const constraint = undeclaredConstraint(object);
      if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
        constraints.push(constraint);
    }
    if (constraints.length === 1)
      folded.additionalProperties = constraints[0];
    else if (constraints.length > 1)
      folded.additionalProperties = { allOf: constraints };
  }
  return folded;
}
function foldIntersection(json) {
  const allOf = json.allOf;
  if (!Array.isArray(allOf) || allOf.length < 2)
    return;
  for (const key of FOLDABLE_KEYS)
    if (key in json)
      return;
  const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
  let folded = null;
  if (!unions.length) {
    folded = foldObjects(allOf);
  } else {
    const union2 = unions[0];
    const keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
    if (Object.keys(union2).length !== 1)
      return;
    const rest = allOf.filter((m) => m !== union2);
    const branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
    if (branches.some((b) => !b))
      return;
    folded = { [keyword]: branches };
  }
  if (!folded)
    return;
  delete json.allOf;
  assignProps(json, folded);
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema2 = seen.def ?? seen.schema;
    const _cached = { ...schema2 };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema2.allOf = schema2.allOf ?? [];
        schema2.allOf.push(refSchema);
      } else {
        assignProps(schema2, refSchema);
      }
      assignProps(schema2, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema2[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema2[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema2.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema2,
      path: seen.path ?? []
    });
  };
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of [...ctx.seen.entries()].reverse()) {
      flattenRef(entry[0]);
    }
    if (ctx.target !== "openapi-3.0") {
      for (const entry of ctx.seen.entries()) {
        compactTypeUnion(entry[1].def ?? entry[1].schema);
      }
    }
    for (const rewrite of ctx.deferred)
      rewrite();
    if (ctx.intersections.length) {
      const carriers = /* @__PURE__ */ new Map();
      for (const seen of ctx.seen.values()) {
        for (const json of [seen.schema, seen.def]) {
          const allOf = json?.allOf;
          if (!Array.isArray(allOf))
            continue;
          const existing = carriers.get(allOf);
          if (existing)
            existing.push(json);
          else
            carriers.set(allOf, [json]);
        }
      }
      for (const allOf of ctx.intersections) {
        for (const json of carriers.get(allOf) ?? [])
          foldIntersection(json);
      }
    }
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {
  } else {
  }
  if (ctx.external?.uri) {
    const id4 = ctx.external.registry.get(schema)?.id;
    if (!id4)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id4);
  }
  assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== void 0 && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.def && seen.defId) {
        if (seen.def.id === seen.defId)
          delete seen.def.id;
        assignProp(defs, seen.defId, seen.def);
      }
    }
  }
  if (ctx.external)
    ctx.sharedEmitDoneFor = ctx.external;
  if (ctx.external) {
  } else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};

// node_modules/zod/v4/core/json-schema-processors.js
var narrowMin = (agg, key, value) => {
  if (agg[key] === void 0 || value > agg[key])
    agg[key] = value;
};
var narrowMax = (agg, key, value) => {
  if (agg[key] === void 0 || value < agg[key])
    agg[key] = value;
};
var narrowBoth = (agg, value) => {
  narrowMin(agg, "minimum", value);
  narrowMax(agg, "maximum", value);
};
var addDivisor = (agg, value) => {
  agg.multipleOf ?? (agg.multipleOf = []);
  if (!agg.multipleOf.includes(value))
    agg.multipleOf.push(value);
};
var addPattern = (agg, pattern) => {
  agg.patterns ?? (agg.patterns = /* @__PURE__ */ new Set());
  agg.patterns.add(pattern);
};
var intersectMime = (agg, mime) => {
  agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
};
var setFormat = (agg, format2) => {
  agg.format = format2;
  if (format2.includes("int"))
    agg.isInt = true;
};
var minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
var maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
var formatContributor = (ranges) => (agg, def) => {
  setFormat(agg, def.format);
  const [minimum, maximum] = ranges[def.format];
  narrowMin(agg, "minimum", minimum);
  narrowMax(agg, "maximum", maximum);
};
var contributors = {
  greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
  less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
  multiple_of: (agg, def) => addDivisor(agg, def.value),
  number_format: formatContributor(NUMBER_FORMAT_RANGES),
  bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
  min_length: minContributor,
  max_length: maxContributor,
  length_equals: (agg, def) => narrowBoth(agg, def.length),
  min_size: minContributor,
  max_size: maxContributor,
  size_equals: (agg, def) => narrowBoth(agg, def.size),
  string_format: (agg, def) => {
    setFormat(agg, def.format);
    if (def.pattern)
      addPattern(agg, def.pattern);
    if (def.format === "base64" || def.format === "base64url")
      agg.contentEncoding = def.format;
    if (def.local || def.precision === -1)
      agg.laxFormat = true;
  },
  mime_type: (agg, def) => intersectMime(agg, def.mime)
};
function aggregateChecks(schema) {
  const agg = {};
  const def = schema._zod.def;
  const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
  for (const ch of list)
    contributors[ch._zod.def.check]?.(agg, ch._zod.def);
  const bag = schema._zod.bag;
  if (bag.minimum !== void 0)
    narrowMin(agg, "minimum", bag.minimum);
  if (bag.exclusiveMinimum !== void 0)
    narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
  if (bag.maximum !== void 0)
    narrowMax(agg, "maximum", bag.maximum);
  if (bag.exclusiveMaximum !== void 0)
    narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
  if (bag.multipleOf !== void 0)
    addDivisor(agg, bag.multipleOf);
  if (bag.format !== void 0) {
    agg.format ?? (agg.format = bag.format);
    if (bag.format.includes("int"))
      agg.isInt = true;
  }
  if (bag.mime)
    intersectMime(agg, bag.mime);
  for (const pattern of bag.patterns ?? [])
    addPattern(agg, pattern);
  return agg;
}
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
};
var exactPatterns = /* @__PURE__ */ new Map([
  [base64Charset, base64],
  [base64urlCharset, base64url]
]);
var exactPattern = (p) => exactPatterns.get(p) ?? p;
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format: format2, patterns: patterns2, contentEncoding, laxFormat } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format2) {
    json.format = formatMap[format2] ?? format2;
    if (json.format === "")
      delete json.format;
    if (format2 === "time" || laxFormat) {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns2 && patterns2.size > 0) {
    const patternList = [...patterns2].map(exactPattern);
    if (patternList.length === 1)
      json.pattern = patternList[0].source;
    else if (patternList.length > 1) {
      json.allOf = [
        ...patternList.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
  json.type = isInt ? "integer" : "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (multipleOf) {
    const divisors = /* @__PURE__ */ new Set();
    for (const divisor of multipleOf) {
      if (Number.isFinite(divisor) && divisor !== 0)
        divisors.add(Math.abs(divisor));
      else
        handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
    }
    const [first, ...rest] = divisors;
    if (first !== void 0)
      json.multipleOf = first;
    if (rest.length)
      json.allOf = [...json.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))];
  }
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var unknownProcessor = (_schema, _ctx, _json, _params) => {
};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.length === 0) {
    json.not = {};
    return;
  }
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  if (def.values.length === 0) {
    json.not = {};
    return;
  }
  const vals = [];
  for (const val of def.values) {
    if (val === void 0) {
      if (handleUnrepresentable(schema, ctx, json, params, "Literal `undefined` cannot be represented in JSON Schema"))
        return;
    } else if (typeof val === "bigint") {
      if (handleUnrepresentable(schema, ctx, json, params, "BigInt literals cannot be represented in JSON Schema"))
        return;
      vals.push(Number(val));
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {
  } else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var customProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
};
var transformProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = processSchema(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
function inputOptin(schema) {
  const def = schema._zod.def;
  if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
    return inputOptin(def.out);
  }
  if (def.type === "catch") {
    return inputOptin(def.innerType);
  }
  return schema._zod.optin;
}
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const shape = def.shape;
  const symbolKeys = Object.getOwnPropertySymbols(shape);
  if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
    return;
  }
  json.type = "object";
  json.properties = {};
  for (const key in shape) {
    assignProp(json.properties, key, processSchema(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    }));
  }
  const requiredKeys = [];
  for (const key of Object.keys(shape)) {
    const field = def.shape[key];
    if (ctx.io === "input" ? inputOptin(field) === void 0 : field._zod.optout === void 0) {
      requiredKeys.push(key);
    }
  }
  if (requiredKeys.length > 0) {
    json.required = requiredKeys;
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = processSchema(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => processSchema(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = processSchema(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = processSchema(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
  ctx.intersections.push(allOf);
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var UNREPRESENTABLE_DEFAULT = Symbol();
function serializeDefaultValue(value, schema, ctx, json, params) {
  let unrepresentable = false;
  const serialized = JSON.stringify(value, (_, val) => {
    if (typeof val !== "bigint")
      return val;
    unrepresentable = true;
    return null;
  });
  if (!unrepresentable)
    return JSON.parse(serialized);
  handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
  return UNREPRESENTABLE_DEFAULT;
}
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json.default = value;
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io !== "input")
    return;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json._prefault = value;
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(void 0);
  } catch {
    handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  processSchema(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};

// node_modules/zod/v4/classic/errors.js
var _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function _lazyMethod(proto, key, make) {
  Object.defineProperty(proto, key, {
    configurable: true,
    enumerable: false,
    get() {
      const value = make(this);
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
      return value;
    },
    set(value) {
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    }
  });
}
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  const proto = Object.getPrototypeOf(inst);
  if (_installedErrorProtos.has(proto))
    return;
  _installedErrorProtos.add(proto);
  _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
  _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
  _lazyMethod(proto, "addIssue", (self) => (issue2) => {
    self.issues.push(issue2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  _lazyMethod(proto, "addIssues", (self) => (issues2) => {
    self.issues.push(...issues2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  Object.defineProperty(proto, "isEmpty", {
    configurable: true,
    enumerable: false,
    get() {
      return this.issues.length === 0;
    }
  });
};
var ZodError = /* @__PURE__ */ $constructor("ZodError", initializer2);
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, void 0, {
  Parent: Error
});

// node_modules/zod/v4/classic/parse.js
var parse = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// node_modules/zod/v4/classic/schemas.js
function _ensureDefaultLocale() {
  if (!globalConfig.localeError)
    config(en_default());
}
function _ensureDefaultMemoizer() {
  if (!globalConfig.memoizer)
    config({ memoizer: memoizer() });
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  _ensureDefaultLocale();
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
  return inst;
}, {
  check(...chks) {
    const def = this.def;
    return this.clone(util_exports.mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), { parent: true });
  },
  with(...chks) {
    return this.check(...chks);
  },
  clone(def, params) {
    return clone(this, def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta2) {
    reg.add(this, meta2);
    return this;
  },
  refine(check, params) {
    return this.check(refine(check, params));
  },
  superRefine(refinement, params) {
    return this.check(superRefine(refinement, params));
  },
  overwrite(fn) {
    return this.check(_overwrite(fn));
  },
  optional() {
    return optional(this);
  },
  exactOptional() {
    return exactOptional(this);
  },
  nullable() {
    return nullable(this);
  },
  nullish() {
    return optional(nullable(this));
  },
  nonoptional(params) {
    return nonoptional(this, params);
  },
  array() {
    return array(this);
  },
  or(arg) {
    return union([this, arg]);
  },
  and(arg) {
    return intersection(this, arg);
  },
  transform(tx) {
    return pipe(this, transform(tx));
  },
  default(d) {
    return _default(this, d);
  },
  prefault(d) {
    return prefault(this, d);
  },
  catch(params) {
    return _catch(this, params);
  },
  pipe(target) {
    return pipe(this, target);
  },
  readonly() {
    return readonly(this);
  },
  describe(description) {
    const cl = this.clone();
    globalRegistry.add(cl, { description });
    return cl;
  },
  meta(...args) {
    if (args.length === 0)
      return globalRegistry.get(this);
    const cl = this.clone();
    globalRegistry.add(cl, args[0]);
    return cl;
  },
  isOptional() {
    return this.safeParse(void 0).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  },
  // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
  get "~standard"() {
    return util_exports.hide(this, "~standard", {
      ...standardProps(this),
      jsonSchema: {
        input: createStandardJSONSchemaMethod(this, "input"),
        output: createStandardJSONSchemaMethod(this, "output")
      }
    });
  },
  set "~standard"(value) {
    util_exports.own(this, "~standard", value);
  },
  parse: function _parse2(data, params) {
    return parse(this, data, params, { callee: _parse2 });
  },
  parseAsync: async function _parseAsync2(data, params) {
    return await parseAsync(this, data, params, { callee: _parseAsync2 });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  async safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  // `spa` is an alias: same function object as `safeParseAsync`, as before.
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(value) {
    util_exports.own(this, "spa", value);
  },
  validate(data, params) {
    return validate(this, data, params);
  },
  validateAsync(data, params) {
    return validateAsync(this, data, params);
  },
  encode: function _encode2(data, params) {
    return encode(this, data, params, { callee: _encode2 });
  },
  decode: function _decode2(data, params) {
    return decode(this, data, params, { callee: _decode2 });
  },
  encodeAsync: async function _encodeAsync2(data, params) {
    return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
  },
  decodeAsync: async function _decodeAsync2(data, params) {
    return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
  },
  safeEncode(data, params) {
    return safeEncode(this, data, params);
  },
  safeDecode(data, params) {
    return safeDecode(this, data, params);
  },
  async safeEncodeAsync(data, params) {
    return safeEncodeAsync(this, data, params);
  },
  async safeDecodeAsync(data, params) {
    return safeDecodeAsync(this, data, params);
  },
  toJSONSchema(params) {
    return createToJSONSchemaMethod(this, {})(params);
  },
  // Reads through to the registry on every access, so it must not cache.
  get description() {
    return globalRegistry.get(this)?.description;
  },
  // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
  get _def() {
    return this._zod.def;
  }
});
var _ZodString = /* @__PURE__ */ $constructor(
  "_ZodString",
  (inst, def) => {
    $ZodString.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
  },
  /* @__PURE__ */ util_exports.derived({
    format: (inst) => aggregateChecks(inst).format ?? null,
    minLength: (inst) => aggregateChecks(inst).minimum ?? null,
    maxLength: (inst) => aggregateChecks(inst).maximum ?? null
  }, {
    regex(...args) {
      return this.check(_regex(...args));
    },
    includes(...args) {
      return this.check(_includes(...args));
    },
    startsWith(...args) {
      return this.check(_startsWith(...args));
    },
    endsWith(...args) {
      return this.check(_endsWith(...args));
    },
    min(...args) {
      return this.check(_minLength(...args));
    },
    max(...args) {
      return this.check(_maxLength(...args));
    },
    length(...args) {
      return this.check(_length(...args));
    },
    nonempty(...args) {
      return this.check(_minLength(1, ...args));
    },
    lowercase(params) {
      return this.check(_lowercase(params));
    },
    uppercase(params) {
      return this.check(_uppercase(params));
    },
    trim() {
      return this.check(_trim());
    },
    normalize(...args) {
      return this.check(_normalize(...args));
    },
    toLowerCase() {
      return this.check(_toLowerCase());
    },
    toUpperCase() {
      return this.check(_toUpperCase());
    },
    slugify() {
      return this.check(_slugify());
    }
  })
);
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
}, {
  email(params) {
    return this.check(_email(ZodEmail, params));
  },
  url(params) {
    return this.check(_url(ZodURL, params));
  },
  jwt(params) {
    return this.check(_jwt(ZodJWT, params));
  },
  emoji(params) {
    return this.check(_emoji2(ZodEmoji, params));
  },
  guid(params) {
    return this.check(_guid(ZodGUID, params));
  },
  uuid(params) {
    return this.check(_uuid(ZodUUID, params));
  },
  uuidv4(params) {
    return this.check(_uuidv4(ZodUUID, params));
  },
  uuidv6(params) {
    return this.check(_uuidv6(ZodUUID, params));
  },
  uuidv7(params) {
    return this.check(_uuidv7(ZodUUID, params));
  },
  nanoid(params) {
    return this.check(_nanoid(ZodNanoID, params));
  },
  cuid(params) {
    return this.check(_cuid(ZodCUID, params));
  },
  cuid2(params) {
    return this.check(_cuid2(ZodCUID2, params));
  },
  ulid(params) {
    return this.check(_ulid(ZodULID, params));
  },
  base64(params) {
    return this.check(_base64(ZodBase64, params));
  },
  base64url(params) {
    return this.check(_base64url(ZodBase64URL, params));
  },
  xid(params) {
    return this.check(_xid(ZodXID, params));
  },
  ksuid(params) {
    return this.check(_ksuid(ZodKSUID, params));
  },
  ipv4(params) {
    return this.check(_ipv4(ZodIPv4, params));
  },
  ipv6(params) {
    return this.check(_ipv6(ZodIPv6, params));
  },
  cidrv4(params) {
    return this.check(_cidrv4(ZodCIDRv4, params));
  },
  cidrv6(params) {
    return this.check(_cidrv6(ZodCIDRv6, params));
  },
  e164(params) {
    return this.check(_e164(ZodE164, params));
  },
  datetime(params) {
    return this.check(_isoDateTime(ZodISODateTime, params));
  },
  date(params) {
    return this.check(_isoDate(ZodISODate, params));
  },
  time(params) {
    return this.check(_isoTime(ZodISOTime, params));
  },
  duration(params) {
    return this.check(_isoDuration(ZodISODuration, params));
  }
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor(
  "ZodNumber",
  (inst, def) => {
    $ZodNumber.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
    inst.isFinite = true;
  },
  /* @__PURE__ */ util_exports.derived({
    minValue: (inst) => {
      const { minimum, exclusiveMinimum } = aggregateChecks(inst);
      return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
    },
    maxValue: (inst) => {
      const { maximum, exclusiveMaximum } = aggregateChecks(inst);
      return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
    },
    isInt: (inst) => {
      const { isInt, multipleOf } = aggregateChecks(inst);
      return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
    },
    format: (inst) => aggregateChecks(inst).format ?? null
  }, {
    gt(value, params) {
      return this.check(_gt(value, params));
    },
    gte(value, params) {
      return this.check(_gte(value, params));
    },
    min(value, params) {
      return this.check(_gte(value, params));
    },
    lt(value, params) {
      return this.check(_lt(value, params));
    },
    lte(value, params) {
      return this.check(_lte(value, params));
    },
    max(value, params) {
      return this.check(_lte(value, params));
    },
    int(params) {
      return this.check(int(params));
    },
    safe(params) {
      return this.check(int(params));
    },
    positive(params) {
      return this.check(_gt(0, params));
    },
    nonnegative(params) {
      return this.check(_gte(0, params));
    },
    negative(params) {
      return this.check(_lt(0, params));
    },
    nonpositive(params) {
      return this.check(_lte(0, params));
    },
    multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    },
    step(value, params) {
      return this.check(_multipleOf(value, params));
    },
    finite() {
      return this;
    }
  })
);
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
}, {
  min(n, params) {
    return this.check(_minLength(n, params));
  },
  nonempty(params) {
    return this.check(_minLength(1, params));
  },
  max(n, params) {
    return this.check(_maxLength(n, params));
  },
  length(n, params) {
    return this.check(_length(n, params));
  },
  unwrap() {
    return this.element;
  }
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  util_exports.installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
}, {
  keyof() {
    return _enum(Object.keys(this._zod.def.shape));
  },
  catchall(catchall) {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall }));
  },
  passthrough() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  loose() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  strict() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: never() }));
  },
  strip() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: void 0 }));
  },
  extend(incoming) {
    return util_exports.extend(this, incoming);
  },
  safeExtend(incoming) {
    return util_exports.safeExtend(this, incoming);
  },
  merge(other) {
    return util_exports.merge(this, other);
  },
  pick(mask) {
    return util_exports.pick(this, mask);
  },
  omit(mask) {
    return util_exports.omit(this, mask);
  },
  partial(...args) {
    return util_exports.partial(ZodOptional, this, args[0]);
  },
  exactPartial(...args) {
    return util_exports.partial(ZodExactOptional, this, args[0], "exactPartial");
  },
  required(...args) {
    return util_exports.required(ZodNonOptional, this, args[0]);
  }
});
function strictObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: never(),
    ...util_exports.normalizeParams(params)
  });
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...util_exports.normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = [...inst._zod.values];
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...util_exports.normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...util_exports.normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(util_exports.issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(util_exports.issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : util_exports.constantCatch(catchValue)
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
    // ...util.normalizeParams(params),
  });
}
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}

// node_modules/date-fns/constants.js
var daysInYear = 365.2425;
var maxTime = Math.pow(10, 8) * 24 * 60 * 60 * 1e3;
var minTime = -maxTime;
var millisecondsInWeek = 6048e5;
var millisecondsInDay = 864e5;
var millisecondsInMinute = 6e4;
var millisecondsInHour = 36e5;
var secondsInHour = 3600;
var secondsInDay = secondsInHour * 24;
var secondsInWeek = secondsInDay * 7;
var secondsInYear = secondsInDay * daysInYear;
var secondsInMonth = secondsInYear / 12;
var secondsInQuarter = secondsInMonth * 3;
var constructFromSymbol = Symbol.for("constructDateFrom");

// node_modules/date-fns/constructFrom.js
function constructFrom(date2, value) {
  if (typeof date2 === "function") return date2(value);
  if (date2 && typeof date2 === "object" && constructFromSymbol in date2)
    return date2[constructFromSymbol](value);
  if (date2 instanceof Date) return new date2.constructor(value);
  return new Date(value);
}

// node_modules/date-fns/toDate.js
function toDate(argument, context) {
  return constructFrom(context || argument, argument);
}

// node_modules/date-fns/addDays.js
function addDays(date2, amount, options) {
  const _date2 = toDate(date2, options?.in);
  if (isNaN(amount)) return constructFrom(options?.in || date2, NaN);
  if (!amount) return _date2;
  _date2.setDate(_date2.getDate() + amount);
  return _date2;
}

// node_modules/date-fns/addMonths.js
function addMonths(date2, amount, options) {
  const _date2 = toDate(date2, options?.in);
  if (isNaN(amount)) return constructFrom(options?.in || date2, NaN);
  if (!amount) {
    return _date2;
  }
  const dayOfMonth = _date2.getDate();
  const endOfDesiredMonth = constructFrom(options?.in || date2, _date2.getTime());
  endOfDesiredMonth.setMonth(_date2.getMonth() + amount + 1, 0);
  const daysInMonth = endOfDesiredMonth.getDate();
  if (dayOfMonth >= daysInMonth) {
    return endOfDesiredMonth;
  } else {
    _date2.setFullYear(
      endOfDesiredMonth.getFullYear(),
      endOfDesiredMonth.getMonth(),
      dayOfMonth
    );
    return _date2;
  }
}

// node_modules/date-fns/_lib/defaultOptions.js
var defaultOptions = {};
function getDefaultOptions() {
  return defaultOptions;
}

// node_modules/date-fns/startOfWeek.js
function startOfWeek(date2, options) {
  const defaultOptions2 = getDefaultOptions();
  const weekStartsOn = options?.weekStartsOn ?? options?.locale?.options?.weekStartsOn ?? defaultOptions2.weekStartsOn ?? defaultOptions2.locale?.options?.weekStartsOn ?? 0;
  const _date2 = toDate(date2, options?.in);
  const day = _date2.getDay();
  const diff = (day < weekStartsOn ? 7 : 0) + day - weekStartsOn;
  _date2.setDate(_date2.getDate() - diff);
  _date2.setHours(0, 0, 0, 0);
  return _date2;
}

// node_modules/date-fns/startOfISOWeek.js
function startOfISOWeek(date2, options) {
  return startOfWeek(date2, { ...options, weekStartsOn: 1 });
}

// node_modules/date-fns/getISOWeekYear.js
function getISOWeekYear(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const year = _date2.getFullYear();
  const fourthOfJanuaryOfNextYear = constructFrom(_date2, 0);
  fourthOfJanuaryOfNextYear.setFullYear(year + 1, 0, 4);
  fourthOfJanuaryOfNextYear.setHours(0, 0, 0, 0);
  const startOfNextYear = startOfISOWeek(fourthOfJanuaryOfNextYear);
  const fourthOfJanuaryOfThisYear = constructFrom(_date2, 0);
  fourthOfJanuaryOfThisYear.setFullYear(year, 0, 4);
  fourthOfJanuaryOfThisYear.setHours(0, 0, 0, 0);
  const startOfThisYear = startOfISOWeek(fourthOfJanuaryOfThisYear);
  if (_date2.getTime() >= startOfNextYear.getTime()) {
    return year + 1;
  } else if (_date2.getTime() >= startOfThisYear.getTime()) {
    return year;
  } else {
    return year - 1;
  }
}

// node_modules/date-fns/_lib/getTimezoneOffsetInMilliseconds.js
function getTimezoneOffsetInMilliseconds(date2) {
  const _date2 = toDate(date2);
  const utcDate = new Date(
    Date.UTC(
      _date2.getFullYear(),
      _date2.getMonth(),
      _date2.getDate(),
      _date2.getHours(),
      _date2.getMinutes(),
      _date2.getSeconds(),
      _date2.getMilliseconds()
    )
  );
  utcDate.setUTCFullYear(_date2.getFullYear());
  return +date2 - +utcDate;
}

// node_modules/date-fns/_lib/normalizeDates.js
function normalizeDates(context, ...dates) {
  const normalize = constructFrom.bind(
    null,
    context || dates.find((date2) => typeof date2 === "object")
  );
  return dates.map(normalize);
}

// node_modules/date-fns/startOfDay.js
function startOfDay(date2, options) {
  const _date2 = toDate(date2, options?.in);
  _date2.setHours(0, 0, 0, 0);
  return _date2;
}

// node_modules/date-fns/differenceInCalendarDays.js
function differenceInCalendarDays(laterDate, earlierDate, options) {
  const [laterDate_, earlierDate_] = normalizeDates(
    options?.in,
    laterDate,
    earlierDate
  );
  const laterStartOfDay = startOfDay(laterDate_);
  const earlierStartOfDay = startOfDay(earlierDate_);
  const laterTimestamp = +laterStartOfDay - getTimezoneOffsetInMilliseconds(laterStartOfDay);
  const earlierTimestamp = +earlierStartOfDay - getTimezoneOffsetInMilliseconds(earlierStartOfDay);
  return Math.round((laterTimestamp - earlierTimestamp) / millisecondsInDay);
}

// node_modules/date-fns/startOfISOWeekYear.js
function startOfISOWeekYear(date2, options) {
  const year = getISOWeekYear(date2, options);
  const fourthOfJanuary = constructFrom(options?.in || date2, 0);
  fourthOfJanuary.setFullYear(year, 0, 4);
  fourthOfJanuary.setHours(0, 0, 0, 0);
  return startOfISOWeek(fourthOfJanuary);
}

// node_modules/date-fns/isDate.js
function isDate(value) {
  return value instanceof Date || typeof value === "object" && Object.prototype.toString.call(value) === "[object Date]";
}

// node_modules/date-fns/isValid.js
function isValid(date2) {
  return !(!isDate(date2) && typeof date2 !== "number" || isNaN(+toDate(date2)));
}

// node_modules/date-fns/startOfMonth.js
function startOfMonth(date2, options) {
  const _date2 = toDate(date2, options?.in);
  _date2.setDate(1);
  _date2.setHours(0, 0, 0, 0);
  return _date2;
}

// node_modules/date-fns/startOfYear.js
function startOfYear(date2, options) {
  const date_ = toDate(date2, options?.in);
  date_.setFullYear(date_.getFullYear(), 0, 1);
  date_.setHours(0, 0, 0, 0);
  return date_;
}

// node_modules/date-fns/locale/en-US/_lib/formatDistance.js
var formatDistanceLocale = {
  lessThanXSeconds: {
    one: "less than a second",
    other: "less than {{count}} seconds"
  },
  xSeconds: {
    one: "1 second",
    other: "{{count}} seconds"
  },
  halfAMinute: "half a minute",
  lessThanXMinutes: {
    one: "less than a minute",
    other: "less than {{count}} minutes"
  },
  xMinutes: {
    one: "1 minute",
    other: "{{count}} minutes"
  },
  aboutXHours: {
    one: "about 1 hour",
    other: "about {{count}} hours"
  },
  xHours: {
    one: "1 hour",
    other: "{{count}} hours"
  },
  xDays: {
    one: "1 day",
    other: "{{count}} days"
  },
  aboutXWeeks: {
    one: "about 1 week",
    other: "about {{count}} weeks"
  },
  xWeeks: {
    one: "1 week",
    other: "{{count}} weeks"
  },
  aboutXMonths: {
    one: "about 1 month",
    other: "about {{count}} months"
  },
  xMonths: {
    one: "1 month",
    other: "{{count}} months"
  },
  aboutXYears: {
    one: "about 1 year",
    other: "about {{count}} years"
  },
  xYears: {
    one: "1 year",
    other: "{{count}} years"
  },
  overXYears: {
    one: "over 1 year",
    other: "over {{count}} years"
  },
  almostXYears: {
    one: "almost 1 year",
    other: "almost {{count}} years"
  }
};
var formatDistance = (token, count, options) => {
  let result;
  const tokenValue = formatDistanceLocale[token];
  if (typeof tokenValue === "string") {
    result = tokenValue;
  } else if (count === 1) {
    result = tokenValue.one;
  } else {
    result = tokenValue.other.replace("{{count}}", count.toString());
  }
  if (options?.addSuffix) {
    if (options.comparison && options.comparison > 0) {
      return "in " + result;
    } else {
      return result + " ago";
    }
  }
  return result;
};

// node_modules/date-fns/locale/_lib/buildFormatLongFn.js
function buildFormatLongFn(args) {
  return (options = {}) => {
    const width = options.width ? String(options.width) : args.defaultWidth;
    const format2 = args.formats[width] || args.formats[args.defaultWidth];
    return format2;
  };
}

// node_modules/date-fns/locale/en-US/_lib/formatLong.js
var dateFormats = {
  full: "EEEE, MMMM do, y",
  long: "MMMM do, y",
  medium: "MMM d, y",
  short: "MM/dd/yyyy"
};
var timeFormats = {
  full: "h:mm:ss a zzzz",
  long: "h:mm:ss a z",
  medium: "h:mm:ss a",
  short: "h:mm a"
};
var dateTimeFormats = {
  full: "{{date}} 'at' {{time}}",
  long: "{{date}} 'at' {{time}}",
  medium: "{{date}}, {{time}}",
  short: "{{date}}, {{time}}"
};
var formatLong = {
  date: buildFormatLongFn({
    formats: dateFormats,
    defaultWidth: "full"
  }),
  time: buildFormatLongFn({
    formats: timeFormats,
    defaultWidth: "full"
  }),
  dateTime: buildFormatLongFn({
    formats: dateTimeFormats,
    defaultWidth: "full"
  })
};

// node_modules/date-fns/locale/en-US/_lib/formatRelative.js
var formatRelativeLocale = {
  lastWeek: "'last' eeee 'at' p",
  yesterday: "'yesterday at' p",
  today: "'today at' p",
  tomorrow: "'tomorrow at' p",
  nextWeek: "eeee 'at' p",
  other: "P"
};
var formatRelative = (token, _date2, _baseDate, _options) => formatRelativeLocale[token];

// node_modules/date-fns/locale/_lib/buildLocalizeFn.js
function buildLocalizeFn(args) {
  return (value, options) => {
    const context = options?.context ? String(options.context) : "standalone";
    let valuesArray;
    if (context === "formatting" && args.formattingValues) {
      const defaultWidth = args.defaultFormattingWidth || args.defaultWidth;
      const width = options?.width ? String(options.width) : defaultWidth;
      valuesArray = args.formattingValues[width] || args.formattingValues[defaultWidth];
    } else {
      const defaultWidth = args.defaultWidth;
      const width = options?.width ? String(options.width) : args.defaultWidth;
      valuesArray = args.values[width] || args.values[defaultWidth];
    }
    const index = args.argumentCallback ? args.argumentCallback(value) : value;
    return valuesArray[index];
  };
}

// node_modules/date-fns/locale/en-US/_lib/localize.js
var eraValues = {
  narrow: ["B", "A"],
  abbreviated: ["BC", "AD"],
  wide: ["Before Christ", "Anno Domini"]
};
var quarterValues = {
  narrow: ["1", "2", "3", "4"],
  abbreviated: ["Q1", "Q2", "Q3", "Q4"],
  wide: ["1st quarter", "2nd quarter", "3rd quarter", "4th quarter"]
};
var monthValues = {
  narrow: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
  abbreviated: [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ],
  wide: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
  ]
};
var dayValues = {
  narrow: ["S", "M", "T", "W", "T", "F", "S"],
  short: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
  abbreviated: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  wide: [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
  ]
};
var dayPeriodValues = {
  narrow: {
    am: "a",
    pm: "p",
    midnight: "mi",
    noon: "n",
    morning: "morning",
    afternoon: "afternoon",
    evening: "evening",
    night: "night"
  },
  abbreviated: {
    am: "AM",
    pm: "PM",
    midnight: "midnight",
    noon: "noon",
    morning: "morning",
    afternoon: "afternoon",
    evening: "evening",
    night: "night"
  },
  wide: {
    am: "a.m.",
    pm: "p.m.",
    midnight: "midnight",
    noon: "noon",
    morning: "morning",
    afternoon: "afternoon",
    evening: "evening",
    night: "night"
  }
};
var formattingDayPeriodValues = {
  narrow: {
    am: "a",
    pm: "p",
    midnight: "mi",
    noon: "n",
    morning: "in the morning",
    afternoon: "in the afternoon",
    evening: "in the evening",
    night: "at night"
  },
  abbreviated: {
    am: "AM",
    pm: "PM",
    midnight: "midnight",
    noon: "noon",
    morning: "in the morning",
    afternoon: "in the afternoon",
    evening: "in the evening",
    night: "at night"
  },
  wide: {
    am: "a.m.",
    pm: "p.m.",
    midnight: "midnight",
    noon: "noon",
    morning: "in the morning",
    afternoon: "in the afternoon",
    evening: "in the evening",
    night: "at night"
  }
};
var ordinalNumber = (dirtyNumber, _options) => {
  const number3 = Number(dirtyNumber);
  const rem100 = number3 % 100;
  if (rem100 > 20 || rem100 < 10) {
    switch (rem100 % 10) {
      case 1:
        return number3 + "st";
      case 2:
        return number3 + "nd";
      case 3:
        return number3 + "rd";
    }
  }
  return number3 + "th";
};
var localize = {
  ordinalNumber,
  era: buildLocalizeFn({
    values: eraValues,
    defaultWidth: "wide"
  }),
  quarter: buildLocalizeFn({
    values: quarterValues,
    defaultWidth: "wide",
    argumentCallback: (quarter) => quarter - 1
  }),
  month: buildLocalizeFn({
    values: monthValues,
    defaultWidth: "wide"
  }),
  day: buildLocalizeFn({
    values: dayValues,
    defaultWidth: "wide"
  }),
  dayPeriod: buildLocalizeFn({
    values: dayPeriodValues,
    defaultWidth: "wide",
    formattingValues: formattingDayPeriodValues,
    defaultFormattingWidth: "wide"
  })
};

// node_modules/date-fns/locale/_lib/buildMatchFn.js
function buildMatchFn(args) {
  return (string3, options = {}) => {
    const width = options.width;
    const matchPattern = width && args.matchPatterns[width] || args.matchPatterns[args.defaultMatchWidth];
    const matchResult = string3.match(matchPattern);
    if (!matchResult) {
      return null;
    }
    const matchedString = matchResult[0];
    const parsePatterns = width && args.parsePatterns[width] || args.parsePatterns[args.defaultParseWidth];
    const key = Array.isArray(parsePatterns) ? findIndex(parsePatterns, (pattern) => pattern.test(matchedString)) : (
      // [TODO] -- I challenge you to fix the type
      findKey(parsePatterns, (pattern) => pattern.test(matchedString))
    );
    let value;
    value = args.valueCallback ? args.valueCallback(key) : key;
    value = options.valueCallback ? (
      // [TODO] -- I challenge you to fix the type
      options.valueCallback(value)
    ) : value;
    const rest = string3.slice(matchedString.length);
    return { value, rest };
  };
}
function findKey(object, predicate) {
  for (const key in object) {
    if (Object.prototype.hasOwnProperty.call(object, key) && predicate(object[key])) {
      return key;
    }
  }
  return void 0;
}
function findIndex(array2, predicate) {
  for (let key = 0; key < array2.length; key++) {
    if (predicate(array2[key])) {
      return key;
    }
  }
  return void 0;
}

// node_modules/date-fns/locale/_lib/buildMatchPatternFn.js
function buildMatchPatternFn(args) {
  return (string3, options = {}) => {
    const matchResult = string3.match(args.matchPattern);
    if (!matchResult) return null;
    const matchedString = matchResult[0];
    const parseResult = string3.match(args.parsePattern);
    if (!parseResult) return null;
    let value = args.valueCallback ? args.valueCallback(parseResult[0]) : parseResult[0];
    value = options.valueCallback ? options.valueCallback(value) : value;
    const rest = string3.slice(matchedString.length);
    return { value, rest };
  };
}

// node_modules/date-fns/locale/en-US/_lib/match.js
var matchOrdinalNumberPattern = /^(\d+)(th|st|nd|rd)?/i;
var parseOrdinalNumberPattern = /\d+/i;
var matchEraPatterns = {
  narrow: /^(b|a)/i,
  abbreviated: /^(b\.?\s?c\.?|b\.?\s?c\.?\s?e\.?|a\.?\s?d\.?|c\.?\s?e\.?)/i,
  wide: /^(before christ|before common era|anno domini|common era)/i
};
var parseEraPatterns = {
  any: [/^b/i, /^(a|c)/i]
};
var matchQuarterPatterns = {
  narrow: /^[1234]/i,
  abbreviated: /^q[1234]/i,
  wide: /^[1234](th|st|nd|rd)? quarter/i
};
var parseQuarterPatterns = {
  any: [/1/i, /2/i, /3/i, /4/i]
};
var matchMonthPatterns = {
  narrow: /^[jfmasond]/i,
  abbreviated: /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
  wide: /^(january|february|march|april|may|june|july|august|september|october|november|december)/i
};
var parseMonthPatterns = {
  narrow: [
    /^j/i,
    /^f/i,
    /^m/i,
    /^a/i,
    /^m/i,
    /^j/i,
    /^j/i,
    /^a/i,
    /^s/i,
    /^o/i,
    /^n/i,
    /^d/i
  ],
  any: [
    /^ja/i,
    /^f/i,
    /^mar/i,
    /^ap/i,
    /^may/i,
    /^jun/i,
    /^jul/i,
    /^au/i,
    /^s/i,
    /^o/i,
    /^n/i,
    /^d/i
  ]
};
var matchDayPatterns = {
  narrow: /^[smtwf]/i,
  short: /^(su|mo|tu|we|th|fr|sa)/i,
  abbreviated: /^(sun|mon|tue|wed|thu|fri|sat)/i,
  wide: /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i
};
var parseDayPatterns = {
  narrow: [/^s/i, /^m/i, /^t/i, /^w/i, /^t/i, /^f/i, /^s/i],
  any: [/^su/i, /^m/i, /^tu/i, /^w/i, /^th/i, /^f/i, /^sa/i]
};
var matchDayPeriodPatterns = {
  narrow: /^(a|p|mi|n|(in the|at) (morning|afternoon|evening|night))/i,
  any: /^([ap]\.?\s?m\.?|midnight|noon|(in the|at) (morning|afternoon|evening|night))/i
};
var parseDayPeriodPatterns = {
  any: {
    am: /^a/i,
    pm: /^p/i,
    midnight: /^mi/i,
    noon: /^no/i,
    morning: /morning/i,
    afternoon: /afternoon/i,
    evening: /evening/i,
    night: /night/i
  }
};
var match = {
  ordinalNumber: buildMatchPatternFn({
    matchPattern: matchOrdinalNumberPattern,
    parsePattern: parseOrdinalNumberPattern,
    valueCallback: (value) => parseInt(value, 10)
  }),
  era: buildMatchFn({
    matchPatterns: matchEraPatterns,
    defaultMatchWidth: "wide",
    parsePatterns: parseEraPatterns,
    defaultParseWidth: "any"
  }),
  quarter: buildMatchFn({
    matchPatterns: matchQuarterPatterns,
    defaultMatchWidth: "wide",
    parsePatterns: parseQuarterPatterns,
    defaultParseWidth: "any",
    valueCallback: (index) => index + 1
  }),
  month: buildMatchFn({
    matchPatterns: matchMonthPatterns,
    defaultMatchWidth: "wide",
    parsePatterns: parseMonthPatterns,
    defaultParseWidth: "any"
  }),
  day: buildMatchFn({
    matchPatterns: matchDayPatterns,
    defaultMatchWidth: "wide",
    parsePatterns: parseDayPatterns,
    defaultParseWidth: "any"
  }),
  dayPeriod: buildMatchFn({
    matchPatterns: matchDayPeriodPatterns,
    defaultMatchWidth: "any",
    parsePatterns: parseDayPeriodPatterns,
    defaultParseWidth: "any"
  })
};

// node_modules/date-fns/locale/en-US.js
var enUS = {
  code: "en-US",
  formatDistance,
  formatLong,
  formatRelative,
  localize,
  match,
  options: {
    weekStartsOn: 0,
    firstWeekContainsDate: 1
  }
};

// node_modules/date-fns/getDayOfYear.js
function getDayOfYear(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const diff = differenceInCalendarDays(_date2, startOfYear(_date2));
  const dayOfYear = diff + 1;
  return dayOfYear;
}

// node_modules/date-fns/getISOWeek.js
function getISOWeek(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const diff = +startOfISOWeek(_date2) - +startOfISOWeekYear(_date2);
  return Math.round(diff / millisecondsInWeek) + 1;
}

// node_modules/date-fns/getWeekYear.js
function getWeekYear(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const year = _date2.getFullYear();
  const defaultOptions2 = getDefaultOptions();
  const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
  const firstWeekOfNextYear = constructFrom(options?.in || date2, 0);
  firstWeekOfNextYear.setFullYear(year + 1, 0, firstWeekContainsDate);
  firstWeekOfNextYear.setHours(0, 0, 0, 0);
  const startOfNextYear = startOfWeek(firstWeekOfNextYear, options);
  const firstWeekOfThisYear = constructFrom(options?.in || date2, 0);
  firstWeekOfThisYear.setFullYear(year, 0, firstWeekContainsDate);
  firstWeekOfThisYear.setHours(0, 0, 0, 0);
  const startOfThisYear = startOfWeek(firstWeekOfThisYear, options);
  if (+_date2 >= +startOfNextYear) {
    return year + 1;
  } else if (+_date2 >= +startOfThisYear) {
    return year;
  } else {
    return year - 1;
  }
}

// node_modules/date-fns/startOfWeekYear.js
function startOfWeekYear(date2, options) {
  const defaultOptions2 = getDefaultOptions();
  const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
  const year = getWeekYear(date2, options);
  const firstWeek = constructFrom(options?.in || date2, 0);
  firstWeek.setFullYear(year, 0, firstWeekContainsDate);
  firstWeek.setHours(0, 0, 0, 0);
  const _date2 = startOfWeek(firstWeek, options);
  return _date2;
}

// node_modules/date-fns/getWeek.js
function getWeek(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const diff = +startOfWeek(_date2, options) - +startOfWeekYear(_date2, options);
  return Math.round(diff / millisecondsInWeek) + 1;
}

// node_modules/date-fns/_lib/addLeadingZeros.js
function addLeadingZeros(number3, targetLength) {
  const sign = number3 < 0 ? "-" : "";
  const output = Math.abs(number3).toString().padStart(targetLength, "0");
  return sign + output;
}

// node_modules/date-fns/_lib/format/lightFormatters.js
var lightFormatters = {
  // Year
  y(date2, token) {
    const signedYear = date2.getFullYear();
    const year = signedYear > 0 ? signedYear : 1 - signedYear;
    return addLeadingZeros(token === "yy" ? year % 100 : year, token.length);
  },
  // Month
  M(date2, token) {
    const month = date2.getMonth();
    return token === "M" ? String(month + 1) : addLeadingZeros(month + 1, 2);
  },
  // Day of the month
  d(date2, token) {
    return addLeadingZeros(date2.getDate(), token.length);
  },
  // AM or PM
  a(date2, token) {
    const dayPeriodEnumValue = date2.getHours() / 12 >= 1 ? "pm" : "am";
    switch (token) {
      case "a":
      case "aa":
        return dayPeriodEnumValue.toUpperCase();
      case "aaa":
        return dayPeriodEnumValue;
      case "aaaaa":
        return dayPeriodEnumValue[0];
      case "aaaa":
      default:
        return dayPeriodEnumValue === "am" ? "a.m." : "p.m.";
    }
  },
  // Hour [1-12]
  h(date2, token) {
    return addLeadingZeros(date2.getHours() % 12 || 12, token.length);
  },
  // Hour [0-23]
  H(date2, token) {
    return addLeadingZeros(date2.getHours(), token.length);
  },
  // Minute
  m(date2, token) {
    return addLeadingZeros(date2.getMinutes(), token.length);
  },
  // Second
  s(date2, token) {
    return addLeadingZeros(date2.getSeconds(), token.length);
  },
  // Fraction of second
  S(date2, token) {
    const numberOfDigits = token.length;
    const milliseconds = date2.getMilliseconds();
    const fractionalSeconds = Math.trunc(
      milliseconds * Math.pow(10, numberOfDigits - 3)
    );
    return addLeadingZeros(fractionalSeconds, token.length);
  }
};

// node_modules/date-fns/_lib/format/formatters.js
var dayPeriodEnum = {
  am: "am",
  pm: "pm",
  midnight: "midnight",
  noon: "noon",
  morning: "morning",
  afternoon: "afternoon",
  evening: "evening",
  night: "night"
};
var formatters = {
  // Era
  G: function(date2, token, localize2) {
    const era = date2.getFullYear() > 0 ? 1 : 0;
    switch (token) {
      // AD, BC
      case "G":
      case "GG":
      case "GGG":
        return localize2.era(era, { width: "abbreviated" });
      // A, B
      case "GGGGG":
        return localize2.era(era, { width: "narrow" });
      // Anno Domini, Before Christ
      case "GGGG":
      default:
        return localize2.era(era, { width: "wide" });
    }
  },
  // Year
  y: function(date2, token, localize2) {
    if (token === "yo") {
      const signedYear = date2.getFullYear();
      const year = signedYear > 0 ? signedYear : 1 - signedYear;
      return localize2.ordinalNumber(year, { unit: "year" });
    }
    return lightFormatters.y(date2, token);
  },
  // Local week-numbering year
  Y: function(date2, token, localize2, options) {
    const signedWeekYear = getWeekYear(date2, options);
    const weekYear = signedWeekYear > 0 ? signedWeekYear : 1 - signedWeekYear;
    if (token === "YY") {
      const twoDigitYear = weekYear % 100;
      return addLeadingZeros(twoDigitYear, 2);
    }
    if (token === "Yo") {
      return localize2.ordinalNumber(weekYear, { unit: "year" });
    }
    return addLeadingZeros(weekYear, token.length);
  },
  // ISO week-numbering year
  R: function(date2, token) {
    const isoWeekYear = getISOWeekYear(date2);
    return addLeadingZeros(isoWeekYear, token.length);
  },
  // Extended year. This is a single number designating the year of this calendar system.
  // The main difference between `y` and `u` localizers are B.C. years:
  // | Year | `y` | `u` |
  // |------|-----|-----|
  // | AC 1 |   1 |   1 |
  // | BC 1 |   1 |   0 |
  // | BC 2 |   2 |  -1 |
  // Also `yy` always returns the last two digits of a year,
  // while `uu` pads single digit years to 2 characters and returns other years unchanged.
  u: function(date2, token) {
    const year = date2.getFullYear();
    return addLeadingZeros(year, token.length);
  },
  // Quarter
  Q: function(date2, token, localize2) {
    const quarter = Math.ceil((date2.getMonth() + 1) / 3);
    switch (token) {
      // 1, 2, 3, 4
      case "Q":
        return String(quarter);
      // 01, 02, 03, 04
      case "QQ":
        return addLeadingZeros(quarter, 2);
      // 1st, 2nd, 3rd, 4th
      case "Qo":
        return localize2.ordinalNumber(quarter, { unit: "quarter" });
      // Q1, Q2, Q3, Q4
      case "QQQ":
        return localize2.quarter(quarter, {
          width: "abbreviated",
          context: "formatting"
        });
      // 1, 2, 3, 4 (narrow quarter; could be not numerical)
      case "QQQQQ":
        return localize2.quarter(quarter, {
          width: "narrow",
          context: "formatting"
        });
      // 1st quarter, 2nd quarter, ...
      case "QQQQ":
      default:
        return localize2.quarter(quarter, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // Stand-alone quarter
  q: function(date2, token, localize2) {
    const quarter = Math.ceil((date2.getMonth() + 1) / 3);
    switch (token) {
      // 1, 2, 3, 4
      case "q":
        return String(quarter);
      // 01, 02, 03, 04
      case "qq":
        return addLeadingZeros(quarter, 2);
      // 1st, 2nd, 3rd, 4th
      case "qo":
        return localize2.ordinalNumber(quarter, { unit: "quarter" });
      // Q1, Q2, Q3, Q4
      case "qqq":
        return localize2.quarter(quarter, {
          width: "abbreviated",
          context: "standalone"
        });
      // 1, 2, 3, 4 (narrow quarter; could be not numerical)
      case "qqqqq":
        return localize2.quarter(quarter, {
          width: "narrow",
          context: "standalone"
        });
      // 1st quarter, 2nd quarter, ...
      case "qqqq":
      default:
        return localize2.quarter(quarter, {
          width: "wide",
          context: "standalone"
        });
    }
  },
  // Month
  M: function(date2, token, localize2) {
    const month = date2.getMonth();
    switch (token) {
      case "M":
      case "MM":
        return lightFormatters.M(date2, token);
      // 1st, 2nd, ..., 12th
      case "Mo":
        return localize2.ordinalNumber(month + 1, { unit: "month" });
      // Jan, Feb, ..., Dec
      case "MMM":
        return localize2.month(month, {
          width: "abbreviated",
          context: "formatting"
        });
      // J, F, ..., D
      case "MMMMM":
        return localize2.month(month, {
          width: "narrow",
          context: "formatting"
        });
      // January, February, ..., December
      case "MMMM":
      default:
        return localize2.month(month, { width: "wide", context: "formatting" });
    }
  },
  // Stand-alone month
  L: function(date2, token, localize2) {
    const month = date2.getMonth();
    switch (token) {
      // 1, 2, ..., 12
      case "L":
        return String(month + 1);
      // 01, 02, ..., 12
      case "LL":
        return addLeadingZeros(month + 1, 2);
      // 1st, 2nd, ..., 12th
      case "Lo":
        return localize2.ordinalNumber(month + 1, { unit: "month" });
      // Jan, Feb, ..., Dec
      case "LLL":
        return localize2.month(month, {
          width: "abbreviated",
          context: "standalone"
        });
      // J, F, ..., D
      case "LLLLL":
        return localize2.month(month, {
          width: "narrow",
          context: "standalone"
        });
      // January, February, ..., December
      case "LLLL":
      default:
        return localize2.month(month, { width: "wide", context: "standalone" });
    }
  },
  // Local week of year
  w: function(date2, token, localize2, options) {
    const week = getWeek(date2, options);
    if (token === "wo") {
      return localize2.ordinalNumber(week, { unit: "week" });
    }
    return addLeadingZeros(week, token.length);
  },
  // ISO week of year
  I: function(date2, token, localize2) {
    const isoWeek = getISOWeek(date2);
    if (token === "Io") {
      return localize2.ordinalNumber(isoWeek, { unit: "week" });
    }
    return addLeadingZeros(isoWeek, token.length);
  },
  // Day of the month
  d: function(date2, token, localize2) {
    if (token === "do") {
      return localize2.ordinalNumber(date2.getDate(), { unit: "date" });
    }
    return lightFormatters.d(date2, token);
  },
  // Day of year
  D: function(date2, token, localize2) {
    const dayOfYear = getDayOfYear(date2);
    if (token === "Do") {
      return localize2.ordinalNumber(dayOfYear, { unit: "dayOfYear" });
    }
    return addLeadingZeros(dayOfYear, token.length);
  },
  // Day of week
  E: function(date2, token, localize2) {
    const dayOfWeek = date2.getDay();
    switch (token) {
      // Tue
      case "E":
      case "EE":
      case "EEE":
        return localize2.day(dayOfWeek, {
          width: "abbreviated",
          context: "formatting"
        });
      // T
      case "EEEEE":
        return localize2.day(dayOfWeek, {
          width: "narrow",
          context: "formatting"
        });
      // Tu
      case "EEEEEE":
        return localize2.day(dayOfWeek, {
          width: "short",
          context: "formatting"
        });
      // Tuesday
      case "EEEE":
      default:
        return localize2.day(dayOfWeek, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // Local day of week
  e: function(date2, token, localize2, options) {
    const dayOfWeek = date2.getDay();
    const localDayOfWeek = (dayOfWeek - options.weekStartsOn + 8) % 7 || 7;
    switch (token) {
      // Numerical value (Nth day of week with current locale or weekStartsOn)
      case "e":
        return String(localDayOfWeek);
      // Padded numerical value
      case "ee":
        return addLeadingZeros(localDayOfWeek, 2);
      // 1st, 2nd, ..., 7th
      case "eo":
        return localize2.ordinalNumber(localDayOfWeek, { unit: "day" });
      case "eee":
        return localize2.day(dayOfWeek, {
          width: "abbreviated",
          context: "formatting"
        });
      // T
      case "eeeee":
        return localize2.day(dayOfWeek, {
          width: "narrow",
          context: "formatting"
        });
      // Tu
      case "eeeeee":
        return localize2.day(dayOfWeek, {
          width: "short",
          context: "formatting"
        });
      // Tuesday
      case "eeee":
      default:
        return localize2.day(dayOfWeek, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // Stand-alone local day of week
  c: function(date2, token, localize2, options) {
    const dayOfWeek = date2.getDay();
    const localDayOfWeek = (dayOfWeek - options.weekStartsOn + 8) % 7 || 7;
    switch (token) {
      // Numerical value (same as in `e`)
      case "c":
        return String(localDayOfWeek);
      // Padded numerical value
      case "cc":
        return addLeadingZeros(localDayOfWeek, token.length);
      // 1st, 2nd, ..., 7th
      case "co":
        return localize2.ordinalNumber(localDayOfWeek, { unit: "day" });
      case "ccc":
        return localize2.day(dayOfWeek, {
          width: "abbreviated",
          context: "standalone"
        });
      // T
      case "ccccc":
        return localize2.day(dayOfWeek, {
          width: "narrow",
          context: "standalone"
        });
      // Tu
      case "cccccc":
        return localize2.day(dayOfWeek, {
          width: "short",
          context: "standalone"
        });
      // Tuesday
      case "cccc":
      default:
        return localize2.day(dayOfWeek, {
          width: "wide",
          context: "standalone"
        });
    }
  },
  // ISO day of week
  i: function(date2, token, localize2) {
    const dayOfWeek = date2.getDay();
    const isoDayOfWeek = dayOfWeek === 0 ? 7 : dayOfWeek;
    switch (token) {
      // 2
      case "i":
        return String(isoDayOfWeek);
      // 02
      case "ii":
        return addLeadingZeros(isoDayOfWeek, token.length);
      // 2nd
      case "io":
        return localize2.ordinalNumber(isoDayOfWeek, { unit: "day" });
      // Tue
      case "iii":
        return localize2.day(dayOfWeek, {
          width: "abbreviated",
          context: "formatting"
        });
      // T
      case "iiiii":
        return localize2.day(dayOfWeek, {
          width: "narrow",
          context: "formatting"
        });
      // Tu
      case "iiiiii":
        return localize2.day(dayOfWeek, {
          width: "short",
          context: "formatting"
        });
      // Tuesday
      case "iiii":
      default:
        return localize2.day(dayOfWeek, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // AM or PM
  a: function(date2, token, localize2) {
    const hours = date2.getHours();
    const dayPeriodEnumValue = hours / 12 >= 1 ? "pm" : "am";
    switch (token) {
      case "a":
      case "aa":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "abbreviated",
          context: "formatting"
        });
      case "aaa":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "abbreviated",
          context: "formatting"
        }).toLowerCase();
      case "aaaaa":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "narrow",
          context: "formatting"
        });
      case "aaaa":
      default:
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // AM, PM, midnight, noon
  b: function(date2, token, localize2) {
    const hours = date2.getHours();
    let dayPeriodEnumValue;
    if (hours === 12) {
      dayPeriodEnumValue = dayPeriodEnum.noon;
    } else if (hours === 0) {
      dayPeriodEnumValue = dayPeriodEnum.midnight;
    } else {
      dayPeriodEnumValue = hours / 12 >= 1 ? "pm" : "am";
    }
    switch (token) {
      case "b":
      case "bb":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "abbreviated",
          context: "formatting"
        });
      case "bbb":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "abbreviated",
          context: "formatting"
        }).toLowerCase();
      case "bbbbb":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "narrow",
          context: "formatting"
        });
      case "bbbb":
      default:
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // in the morning, in the afternoon, in the evening, at night
  B: function(date2, token, localize2) {
    const hours = date2.getHours();
    let dayPeriodEnumValue;
    if (hours >= 17) {
      dayPeriodEnumValue = dayPeriodEnum.evening;
    } else if (hours >= 12) {
      dayPeriodEnumValue = dayPeriodEnum.afternoon;
    } else if (hours >= 4) {
      dayPeriodEnumValue = dayPeriodEnum.morning;
    } else {
      dayPeriodEnumValue = dayPeriodEnum.night;
    }
    switch (token) {
      case "B":
      case "BB":
      case "BBB":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "abbreviated",
          context: "formatting"
        });
      case "BBBBB":
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "narrow",
          context: "formatting"
        });
      case "BBBB":
      default:
        return localize2.dayPeriod(dayPeriodEnumValue, {
          width: "wide",
          context: "formatting"
        });
    }
  },
  // Hour [1-12]
  h: function(date2, token, localize2) {
    if (token === "ho") {
      let hours = date2.getHours() % 12;
      if (hours === 0) hours = 12;
      return localize2.ordinalNumber(hours, { unit: "hour" });
    }
    return lightFormatters.h(date2, token);
  },
  // Hour [0-23]
  H: function(date2, token, localize2) {
    if (token === "Ho") {
      return localize2.ordinalNumber(date2.getHours(), { unit: "hour" });
    }
    return lightFormatters.H(date2, token);
  },
  // Hour [0-11]
  K: function(date2, token, localize2) {
    const hours = date2.getHours() % 12;
    if (token === "Ko") {
      return localize2.ordinalNumber(hours, { unit: "hour" });
    }
    return addLeadingZeros(hours, token.length);
  },
  // Hour [1-24]
  k: function(date2, token, localize2) {
    let hours = date2.getHours();
    if (hours === 0) hours = 24;
    if (token === "ko") {
      return localize2.ordinalNumber(hours, { unit: "hour" });
    }
    return addLeadingZeros(hours, token.length);
  },
  // Minute
  m: function(date2, token, localize2) {
    if (token === "mo") {
      return localize2.ordinalNumber(date2.getMinutes(), { unit: "minute" });
    }
    return lightFormatters.m(date2, token);
  },
  // Second
  s: function(date2, token, localize2) {
    if (token === "so") {
      return localize2.ordinalNumber(date2.getSeconds(), { unit: "second" });
    }
    return lightFormatters.s(date2, token);
  },
  // Fraction of second
  S: function(date2, token) {
    return lightFormatters.S(date2, token);
  },
  // Timezone (ISO-8601. If offset is 0, output is always `'Z'`)
  X: function(date2, token, _localize) {
    const timezoneOffset = date2.getTimezoneOffset();
    if (timezoneOffset === 0) {
      return "Z";
    }
    switch (token) {
      // Hours and optional minutes
      case "X":
        return formatTimezoneWithOptionalMinutes(timezoneOffset);
      // Hours, minutes and optional seconds without `:` delimiter
      // Note: neither ISO-8601 nor JavaScript supports seconds in timezone offsets
      // so this token always has the same output as `XX`
      case "XXXX":
      case "XX":
        return formatTimezone(timezoneOffset);
      // Hours, minutes and optional seconds with `:` delimiter
      // Note: neither ISO-8601 nor JavaScript supports seconds in timezone offsets
      // so this token always has the same output as `XXX`
      case "XXXXX":
      case "XXX":
      // Hours and minutes with `:` delimiter
      default:
        return formatTimezone(timezoneOffset, ":");
    }
  },
  // Timezone (ISO-8601. If offset is 0, output is `'+00:00'` or equivalent)
  x: function(date2, token, _localize) {
    const timezoneOffset = date2.getTimezoneOffset();
    switch (token) {
      // Hours and optional minutes
      case "x":
        return formatTimezoneWithOptionalMinutes(timezoneOffset);
      // Hours, minutes and optional seconds without `:` delimiter
      // Note: neither ISO-8601 nor JavaScript supports seconds in timezone offsets
      // so this token always has the same output as `xx`
      case "xxxx":
      case "xx":
        return formatTimezone(timezoneOffset);
      // Hours, minutes and optional seconds with `:` delimiter
      // Note: neither ISO-8601 nor JavaScript supports seconds in timezone offsets
      // so this token always has the same output as `xxx`
      case "xxxxx":
      case "xxx":
      // Hours and minutes with `:` delimiter
      default:
        return formatTimezone(timezoneOffset, ":");
    }
  },
  // Timezone (GMT)
  O: function(date2, token, _localize) {
    const timezoneOffset = date2.getTimezoneOffset();
    switch (token) {
      // Short
      case "O":
      case "OO":
      case "OOO":
        return "GMT" + formatTimezoneShort(timezoneOffset, ":");
      // Long
      case "OOOO":
      default:
        return "GMT" + formatTimezone(timezoneOffset, ":");
    }
  },
  // Timezone (specific non-location)
  z: function(date2, token, _localize) {
    const timezoneOffset = date2.getTimezoneOffset();
    switch (token) {
      // Short
      case "z":
      case "zz":
      case "zzz":
        return "GMT" + formatTimezoneShort(timezoneOffset, ":");
      // Long
      case "zzzz":
      default:
        return "GMT" + formatTimezone(timezoneOffset, ":");
    }
  },
  // Seconds timestamp
  t: function(date2, token, _localize) {
    const timestamp = Math.trunc(+date2 / 1e3);
    return addLeadingZeros(timestamp, token.length);
  },
  // Milliseconds timestamp
  T: function(date2, token, _localize) {
    return addLeadingZeros(+date2, token.length);
  }
};
function formatTimezoneShort(offset2, delimiter = "") {
  const sign = offset2 > 0 ? "-" : "+";
  const absOffset = Math.abs(offset2);
  const hours = Math.trunc(absOffset / 60);
  const minutes = absOffset % 60;
  if (minutes === 0) {
    return sign + String(hours);
  }
  return sign + String(hours) + delimiter + addLeadingZeros(minutes, 2);
}
function formatTimezoneWithOptionalMinutes(offset2, delimiter) {
  if (offset2 % 60 === 0) {
    const sign = offset2 > 0 ? "-" : "+";
    return sign + addLeadingZeros(Math.abs(offset2) / 60, 2);
  }
  return formatTimezone(offset2, delimiter);
}
function formatTimezone(offset2, delimiter = "") {
  const sign = offset2 > 0 ? "-" : "+";
  const absOffset = Math.abs(offset2);
  const hours = addLeadingZeros(Math.trunc(absOffset / 60), 2);
  const minutes = addLeadingZeros(absOffset % 60, 2);
  return sign + hours + delimiter + minutes;
}

// node_modules/date-fns/_lib/format/longFormatters.js
var dateLongFormatter = (pattern, formatLong2) => {
  switch (pattern) {
    case "P":
      return formatLong2.date({ width: "short" });
    case "PP":
      return formatLong2.date({ width: "medium" });
    case "PPP":
      return formatLong2.date({ width: "long" });
    case "PPPP":
    default:
      return formatLong2.date({ width: "full" });
  }
};
var timeLongFormatter = (pattern, formatLong2) => {
  switch (pattern) {
    case "p":
      return formatLong2.time({ width: "short" });
    case "pp":
      return formatLong2.time({ width: "medium" });
    case "ppp":
      return formatLong2.time({ width: "long" });
    case "pppp":
    default:
      return formatLong2.time({ width: "full" });
  }
};
var dateTimeLongFormatter = (pattern, formatLong2) => {
  const matchResult = pattern.match(/(P+)(p+)?/) || [];
  const datePattern = matchResult[1];
  const timePattern = matchResult[2];
  if (!timePattern) {
    return dateLongFormatter(pattern, formatLong2);
  }
  let dateTimeFormat;
  switch (datePattern) {
    case "P":
      dateTimeFormat = formatLong2.dateTime({ width: "short" });
      break;
    case "PP":
      dateTimeFormat = formatLong2.dateTime({ width: "medium" });
      break;
    case "PPP":
      dateTimeFormat = formatLong2.dateTime({ width: "long" });
      break;
    case "PPPP":
    default:
      dateTimeFormat = formatLong2.dateTime({ width: "full" });
      break;
  }
  return dateTimeFormat.replace("{{date}}", dateLongFormatter(datePattern, formatLong2)).replace("{{time}}", timeLongFormatter(timePattern, formatLong2));
};
var longFormatters = {
  p: timeLongFormatter,
  P: dateTimeLongFormatter
};

// node_modules/date-fns/_lib/protectedTokens.js
var dayOfYearTokenRE = /^D+$/;
var weekYearTokenRE = /^Y+$/;
var throwTokens = ["D", "DD", "YY", "YYYY"];
function isProtectedDayOfYearToken(token) {
  return dayOfYearTokenRE.test(token);
}
function isProtectedWeekYearToken(token) {
  return weekYearTokenRE.test(token);
}
function warnOrThrowProtectedError(token, format2, input) {
  const _message = message(token, format2, input);
  console.warn(_message);
  if (throwTokens.includes(token)) throw new RangeError(_message);
}
function message(token, format2, input) {
  const subject = token[0] === "Y" ? "years" : "days of the month";
  return `Use \`${token.toLowerCase()}\` instead of \`${token}\` (in \`${format2}\`) for formatting ${subject} to the input \`${input}\`; see: https://github.com/date-fns/date-fns/blob/master/docs/unicodeTokens.md`;
}

// node_modules/date-fns/format.js
var formattingTokensRegExp = /[yYQqMLwIdDecihHKkms]o|(\w)\1*|''|'(''|[^'])+('|$)|./g;
var longFormattingTokensRegExp = /P+p+|P+|p+|''|'(''|[^'])+('|$)|./g;
var escapedStringRegExp = /^'([^]*?)'?$/;
var doubleQuoteRegExp = /''/g;
var unescapedLatinCharacterRegExp = /[a-zA-Z]/;
function format(date2, formatStr, options) {
  const defaultOptions2 = getDefaultOptions();
  const locale = options?.locale ?? defaultOptions2.locale ?? enUS;
  const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
  const weekStartsOn = options?.weekStartsOn ?? options?.locale?.options?.weekStartsOn ?? defaultOptions2.weekStartsOn ?? defaultOptions2.locale?.options?.weekStartsOn ?? 0;
  const originalDate = toDate(date2, options?.in);
  if (!isValid(originalDate)) {
    throw new RangeError("Invalid time value");
  }
  let parts = formatStr.match(longFormattingTokensRegExp).map((substring) => {
    const firstCharacter = substring[0];
    if (firstCharacter === "p" || firstCharacter === "P") {
      const longFormatter = longFormatters[firstCharacter];
      return longFormatter(substring, locale.formatLong);
    }
    return substring;
  }).join("").match(formattingTokensRegExp).map((substring) => {
    if (substring === "''") {
      return { isToken: false, value: "'" };
    }
    const firstCharacter = substring[0];
    if (firstCharacter === "'") {
      return { isToken: false, value: cleanEscapedString(substring) };
    }
    if (formatters[firstCharacter]) {
      return { isToken: true, value: substring };
    }
    if (firstCharacter.match(unescapedLatinCharacterRegExp)) {
      throw new RangeError(
        "Format string contains an unescaped latin alphabet character `" + firstCharacter + "`"
      );
    }
    return { isToken: false, value: substring };
  });
  if (locale.localize.preprocessor) {
    parts = locale.localize.preprocessor(originalDate, parts);
  }
  const formatterOptions = {
    firstWeekContainsDate,
    weekStartsOn,
    locale
  };
  return parts.map((part) => {
    if (!part.isToken) return part.value;
    const token = part.value;
    if (!options?.useAdditionalWeekYearTokens && isProtectedWeekYearToken(token) || !options?.useAdditionalDayOfYearTokens && isProtectedDayOfYearToken(token)) {
      warnOrThrowProtectedError(token, formatStr, String(date2));
    }
    const formatter = formatters[token[0]];
    return formatter(originalDate, token, locale.localize, formatterOptions);
  }).join("");
}
function cleanEscapedString(input) {
  const matched = input.match(escapedStringRegExp);
  if (!matched) {
    return input;
  }
  return matched[1].replace(doubleQuoteRegExp, "'");
}

// node_modules/date-fns/getDaysInMonth.js
function getDaysInMonth(date2, options) {
  const _date2 = toDate(date2, options?.in);
  const year = _date2.getFullYear();
  const monthIndex = _date2.getMonth();
  const lastDayOfMonth = constructFrom(_date2, 0);
  lastDayOfMonth.setFullYear(year, monthIndex + 1, 0);
  lastDayOfMonth.setHours(0, 0, 0, 0);
  return lastDayOfMonth.getDate();
}

// node_modules/date-fns/isAfter.js
function isAfter(date2, dateToCompare) {
  return +toDate(date2) > +toDate(dateToCompare);
}

// node_modules/date-fns/parseISO.js
function parseISO(argument, options) {
  const invalidDate = () => constructFrom(options?.in, NaN);
  const additionalDigits = options?.additionalDigits ?? 2;
  const dateStrings = splitDateString(argument);
  let date2;
  if (dateStrings.date) {
    const parseYearResult = parseYear(dateStrings.date, additionalDigits);
    date2 = parseDate(parseYearResult.restDateString, parseYearResult.year);
  }
  if (!date2 || isNaN(+date2)) return invalidDate();
  const timestamp = +date2;
  let time2 = 0;
  let offset2;
  if (dateStrings.time) {
    time2 = parseTime(dateStrings.time);
    if (isNaN(time2)) return invalidDate();
  }
  if (dateStrings.timezone) {
    offset2 = parseTimezone(dateStrings.timezone);
    if (isNaN(offset2)) return invalidDate();
  } else {
    const tmpDate = new Date(timestamp + time2);
    const result = toDate(0, options?.in);
    result.setFullYear(
      tmpDate.getUTCFullYear(),
      tmpDate.getUTCMonth(),
      tmpDate.getUTCDate()
    );
    result.setHours(
      tmpDate.getUTCHours(),
      tmpDate.getUTCMinutes(),
      tmpDate.getUTCSeconds(),
      tmpDate.getUTCMilliseconds()
    );
    return result;
  }
  return toDate(timestamp + time2 + offset2, options?.in);
}
var patterns = {
  dateTimeDelimiter: /[T ]/,
  timeZoneDelimiter: /[Z ]/i,
  timezone: /([Z+-].*)$/
};
var dateRegex = /^-?(?:(\d{3})|(\d{2})(?:-?(\d{2}))?|W(\d{2})(?:-?(\d{1}))?|)$/;
var timeRegex = /^(\d{2}(?:[.,]\d*)?)(?::?(\d{2}(?:[.,]\d*)?))?(?::?(\d{2}(?:[.,]\d*)?))?$/;
var timezoneRegex = /^([+-])(\d{2})(?::?(\d{2}))?$/;
function splitDateString(dateString) {
  const dateStrings = {};
  const array2 = dateString.split(patterns.dateTimeDelimiter);
  let timeString;
  if (array2.length > 2) {
    return dateStrings;
  }
  if (/:/.test(array2[0])) {
    timeString = array2[0];
  } else {
    dateStrings.date = array2[0];
    timeString = array2[1];
    if (patterns.timeZoneDelimiter.test(dateStrings.date)) {
      dateStrings.date = dateString.split(patterns.timeZoneDelimiter)[0];
      timeString = dateString.substr(
        dateStrings.date.length,
        dateString.length
      );
    }
  }
  if (timeString) {
    const token = patterns.timezone.exec(timeString);
    if (token) {
      dateStrings.time = timeString.replace(token[1], "");
      dateStrings.timezone = token[1];
    } else {
      dateStrings.time = timeString;
    }
  }
  return dateStrings;
}
function parseYear(dateString, additionalDigits) {
  const regex = new RegExp(
    "^(?:(\\d{4}|[+-]\\d{" + (4 + additionalDigits) + "})|(\\d{2}|[+-]\\d{" + (2 + additionalDigits) + "})$)"
  );
  const captures = dateString.match(regex);
  if (!captures) return { year: NaN, restDateString: "" };
  const year = captures[1] ? parseInt(captures[1]) : null;
  const century = captures[2] ? parseInt(captures[2]) : null;
  return {
    year: century === null ? year : century * 100,
    restDateString: dateString.slice((captures[1] || captures[2]).length)
  };
}
function parseDate(dateString, year) {
  if (year === null) return /* @__PURE__ */ new Date(NaN);
  const captures = dateString.match(dateRegex);
  if (!captures) return /* @__PURE__ */ new Date(NaN);
  const isWeekDate = !!captures[4];
  const dayOfYear = parseDateUnit(captures[1]);
  const month = parseDateUnit(captures[2]) - 1;
  const day = parseDateUnit(captures[3]);
  const week = parseDateUnit(captures[4]);
  const dayOfWeek = parseDateUnit(captures[5]) - 1;
  if (isWeekDate) {
    if (!validateWeekDate(year, week, dayOfWeek)) {
      return /* @__PURE__ */ new Date(NaN);
    }
    return dayOfISOWeekYear(year, week, dayOfWeek);
  } else {
    const date2 = /* @__PURE__ */ new Date(0);
    if (!validateDate(year, month, day) || !validateDayOfYearDate(year, dayOfYear)) {
      return /* @__PURE__ */ new Date(NaN);
    }
    date2.setUTCFullYear(year, month, Math.max(dayOfYear, day));
    return date2;
  }
}
function parseDateUnit(value) {
  return value ? parseInt(value) : 1;
}
function parseTime(timeString) {
  const captures = timeString.match(timeRegex);
  if (!captures) return NaN;
  const hours = parseTimeUnit(captures[1]);
  const minutes = parseTimeUnit(captures[2]);
  const seconds = parseTimeUnit(captures[3]);
  if (!validateTime(hours, minutes, seconds)) {
    return NaN;
  }
  return hours * millisecondsInHour + minutes * millisecondsInMinute + seconds * 1e3;
}
function parseTimeUnit(value) {
  return value && parseFloat(value.replace(",", ".")) || 0;
}
function parseTimezone(timezoneString) {
  if (timezoneString === "Z") return 0;
  const captures = timezoneString.match(timezoneRegex);
  if (!captures) return 0;
  const sign = captures[1] === "+" ? -1 : 1;
  const hours = parseInt(captures[2]);
  const minutes = captures[3] && parseInt(captures[3]) || 0;
  if (!validateTimezone(hours, minutes)) {
    return NaN;
  }
  return sign * (hours * millisecondsInHour + minutes * millisecondsInMinute);
}
function dayOfISOWeekYear(isoWeekYear, week, day) {
  const date2 = /* @__PURE__ */ new Date(0);
  date2.setUTCFullYear(isoWeekYear, 0, 4);
  const fourthOfJanuaryDay = date2.getUTCDay() || 7;
  const diff = (week - 1) * 7 + day + 1 - fourthOfJanuaryDay;
  date2.setUTCDate(date2.getUTCDate() + diff);
  return date2;
}
var daysInMonths = [31, null, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function isLeapYearIndex(year) {
  return year % 400 === 0 || year % 4 === 0 && year % 100 !== 0;
}
function validateDate(year, month, date2) {
  return month >= 0 && month <= 11 && date2 >= 1 && date2 <= (daysInMonths[month] || (isLeapYearIndex(year) ? 29 : 28));
}
function validateDayOfYearDate(year, dayOfYear) {
  return dayOfYear >= 1 && dayOfYear <= (isLeapYearIndex(year) ? 366 : 365);
}
function validateWeekDate(_year, week, day) {
  return week >= 1 && week <= 53 && day >= 0 && day <= 6;
}
function validateTime(hours, minutes, seconds) {
  if (hours === 24) {
    return minutes === 0 && seconds === 0;
  }
  return seconds >= 0 && seconds < 60 && minutes >= 0 && minutes < 60 && hours >= 0 && hours < 25;
}
function validateTimezone(_hours, minutes) {
  return minutes >= 0 && minutes <= 59;
}

// src/lib/recurrence.ts
function isoWeekday(date2) {
  const day = date2.getDay();
  return day === 0 ? 7 : day;
}
function toDate2(value) {
  return typeof value === "string" ? parseISO(value) : value;
}
function isValidRule(rule) {
  if (!rule) return false;
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 365) return false;
  if (rule.freq === "weekly" && rule.weekdays) {
    if (rule.weekdays.length === 0) return false;
    if (rule.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return false;
  }
  return ["daily", "weekly", "monthly"].includes(rule.freq);
}
function nextDueDate(rule, from, endsAt, anchorDay) {
  if (!isValidRule(rule)) return null;
  const current = toDate2(from);
  let next;
  switch (rule.freq) {
    case "daily":
      next = addDays(current, rule.interval);
      break;
    case "weekly": {
      const weekdays = [...new Set(rule.weekdays ?? [])].sort((a, b) => a - b);
      if (weekdays.length === 0) {
        next = addDays(current, 7 * rule.interval);
        break;
      }
      const currentDay = isoWeekday(current);
      const laterThisWeek = weekdays.find((d) => d > currentDay);
      if (laterThisWeek !== void 0) {
        next = addDays(current, laterThisWeek - currentDay);
      } else {
        const daysToNextMonday = 8 - currentDay;
        const skipWeeks = (rule.interval - 1) * 7;
        next = addDays(current, daysToNextMonday + skipWeeks + (weekdays[0] - 1));
      }
      break;
    }
    case "monthly":
      next = addMonths(startOfMonth(current), rule.interval);
      next.setDate(Math.min(anchorDay ?? current.getDate(), getDaysInMonth(next)));
      break;
  }
  if (endsAt && isAfter(next, toDate2(endsAt))) return null;
  return format(next, "yyyy-MM-dd");
}

// src/lib/care/schema.ts
var CARE_TASK_TYPES = [
  "watering",
  "fertilizing",
  "sowing",
  "planting",
  "weeding",
  "pruning",
  "harvest",
  "other",
  "spraying"
];
var SAFETY_LABEL_NOTICE = "label-notice";
var SPRAYING_LABEL_NOTICE = {
  en: "Choose a registered product and follow its label; check the pre-harvest interval.",
  lt: "Pasirinkite registruot\u0105 produkt\u0105 ir laikykit\u0117s etiket\u0117s nurodym\u0173; patikrinkite laukimo laikotarp\u012F iki derliaus nu\u0117mimo."
};
var CARE_SPECIES = [
  "apple",
  "pear",
  "plum",
  "cherry",
  "red-currant",
  "black-currant",
  "gooseberry",
  "raspberry",
  "strawberry",
  "tomato",
  "cucumber",
  "potato",
  "carrot"
];
var DEFAULT_REGION = "LT-central";
var required2 = (what) => ({
  error: (iss) => iss.code !== "invalid_type" ? void 0 : iss.input === void 0 ? `${what} is required` : `${what} has the wrong type`
});
var SLUG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
var slug = (what) => string2(required2(what)).regex(SLUG, `${what} must be a lowercase kebab-case slug (e.g. "red-currant")`);
var DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(value) {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
var dateOnlySchema = string2(required2("date")).refine(isRealDate, "date must be a real calendar date formatted yyyy-MM-dd");
var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
var MM_DD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
var monthDaySchema = string2(required2("window date")).regex(MM_DD, 'window date must be formatted MM-DD (e.g. "03-15")').refine((v) => {
  const [m, d] = v.split("-").map(Number);
  return d <= MONTH_DAYS[m - 1];
}, "window date does not exist in the calendar (02-29 is not allowed; use 02-28 or 03-01)");
var bilingualTextSchema = (what, max) => strictObject(
  {
    en: string2(required2(`${what}.en`)).trim().min(1, `${what}.en must not be empty`).max(max, `${what}.en is longer than ${max} characters`),
    lt: string2(required2(`${what}.lt`)).trim().min(1, `${what}.lt must not be empty`).max(max, `${what}.lt is longer than ${max} characters`)
  },
  required2(`${what} (needs both "en" and "lt")`)
);
var bilingualSchema = bilingualTextSchema("text", 600);
var taskTypeSchema = _enum(CARE_TASK_TYPES, {
  error: (iss) => iss.input === void 0 ? "taskType is required" : `unknown taskType ${JSON.stringify(iss.input)}; allowed: ${CARE_TASK_TYPES.join(", ")}`
});
var speciesIdSchema = _enum(CARE_SPECIES, {
  error: (iss) => iss.input === void 0 ? "species is required" : `unknown species ${JSON.stringify(iss.input)}; allowed: ${CARE_SPECIES.join(", ")}`
});
var plantSpeciesSchema = slug("plant species");
var SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
var safeId = (what) => string2(required2(what)).regex(SAFE_ID, `${what} must be 1-64 characters of A-Z a-z 0-9 _ -`);
var regionSchema = string2(required2("region")).regex(/^[A-Z]{2}-[a-z][a-z-]*$/, 'region must look like "LT-central"');
var SOURCE_URL_MESSAGE = "source.url must be an absolute http(s) URL with a host, no credentials, no whitespace or control characters";
function isSafeSourceUrl(u) {
  if (/[\s\u0000-\u001f\u007f]/.test(u)) return false;
  const m = /^https?:\/\/([^/?#]*)/i.exec(u);
  if (!m || m[1] === "" || m[1].includes("@")) return false;
  try {
    const url = new URL(u);
    return url.hostname !== "" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}
var sourceSchema = strictObject(
  {
    title: string2(required2("source.title")).trim().min(3, "source.title is too short").max(200, "source.title is longer than 200 characters"),
    url: string2(required2("source.url")).max(2048, "source.url is longer than 2048 characters").refine(isSafeSourceUrl, SOURCE_URL_MESSAGE),
    retrieved: dateOnlySchema.describe("Date the source was read, yyyy-MM-dd")
  },
  required2("source (title, url, retrieved)")
);
var recurrenceSchema = strictObject({
  freq: _enum(["daily", "weekly", "monthly"], {
    error: 'recurrence.freq must be "daily", "weekly" or "monthly"'
  }),
  interval: number2(required2("recurrence.interval")),
  weekdays: array(number2()).optional()
}).superRefine((r, ctx) => {
  if (!isValidRule(r)) {
    ctx.addIssue({
      code: "custom",
      message: "recurrence is not accepted by isValidRule (interval must be an integer 1-365; weekdays, if given, must be non-empty and ISO 1-7)"
    });
    return;
  }
  if (r.weekdays !== void 0 && r.freq !== "weekly") {
    ctx.addIssue({
      code: "custom",
      path: ["weekdays"],
      message: `recurrence.weekdays is only allowed with freq "weekly" (got "${r.freq}")`
    });
  }
  if (r.weekdays && new Set(r.weekdays).size !== r.weekdays.length) {
    ctx.addIssue({
      code: "custom",
      path: ["weekdays"],
      message: "recurrence.weekdays contains duplicates"
    });
  }
});
var ageBound = number2().int("age must be a whole number of years").min(0).max(100, "age bound must be at most 100 years");
var ageYearsSchema = strictObject({ min: ageBound.optional(), max: ageBound.optional() }).refine(
  (a) => a.min !== void 0 || a.max !== void 0,
  "ageYears needs min or max (omit ageYears for no age limit)"
).refine(
  (a) => a.min === void 0 || a.max === void 0 || a.min <= a.max,
  "ageYears.min must not exceed ageYears.max"
);
var GROUP_REF = /^(\*|[a-z][a-z0-9]*(-[a-z0-9]+)*)$/;
var appliesToSchema = strictObject({
  /** `["*"]` = every variety group, including unmapped varieties. */
  varietyGroups: array(string2().regex(GROUP_REF, 'variety group must be a slug or "*"')).min(1, 'varietyGroups needs at least one entry (use ["*"] for all)').default(["*"]).superRefine((groups, ctx) => {
    if (new Set(groups).size !== groups.length) {
      ctx.addIssue({ code: "custom", message: "varietyGroups contains duplicates" });
    }
    if (groups.includes("*") && groups.length > 1) {
      ctx.addIssue({
        code: "custom",
        message: 'varietyGroups mixes "*" with named groups; use ["*"] alone or list groups'
      });
    }
  }),
  /** Plant age in whole years = year(today) - plantedYear; bounds inclusive. */
  ageYears: ageYearsSchema.optional(),
  regions: array(regionSchema).min(1).default([DEFAULT_REGION])
});
var windowSchema = strictObject(
  { from: monthDaySchema, to: monthDaySchema },
  required2("window ({from, to} as MM-DD)")
).refine(
  (w) => w.from <= w.to,
  "window.from must not be after window.to (windows do not wrap the new year; split into two rules)"
);
var careRuleSchema = strictObject(
  {
    id: string2(required2("rule id")).regex(
      /^(?=.{3,80}$)[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)+$/,
      'rule id must look like "<species>.<topic>.<variant>", e.g. "apple.prune.formative"'
    ),
    taskType: taskTypeSchema,
    appliesTo: appliesToSchema.default({ varietyGroups: ["*"], regions: [DEFAULT_REGION] }),
    window: windowSchema,
    /** Null = a one-off task per season. Yearly = `{freq: "monthly", interval: 12}`. */
    recurrence: recurrenceSchema.nullable(),
    title: bilingualTextSchema("title", 80),
    reason: bilingualTextSchema("reason", 600),
    /**
     * The whole window (start AND end) moves by the garden's spring offset
     * (`springOffsetDays`, frost-date partner). Autumn shifts are out of scope.
     */
    springShiftable: boolean2(required2("springShiftable")),
    source: sourceSchema,
    /** Mandatory `"label-notice"` for spraying; must be null otherwise. */
    safety: literal(SAFETY_LABEL_NOTICE).nullable().default(null)
  },
  required2("rule")
).superRefine((rule, ctx) => {
  if (rule.taskType === "spraying" && rule.safety !== SAFETY_LABEL_NOTICE) {
    ctx.addIssue({
      code: "custom",
      path: ["safety"],
      message: `spraying rule "${rule.id}" must set safety to "${SAFETY_LABEL_NOTICE}"`
    });
  }
  if (rule.taskType !== "spraying" && rule.safety !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["safety"],
      message: `safety is only for spraying rules; "${rule.id}" is ${rule.taskType}, set safety to null`
    });
  }
});
var varietyGroupSchema = strictObject({
  id: slug("variety group id"),
  label: bilingualTextSchema("variety group label", 80)
});
function findProtoKeys(value, path, out) {
  if (value === null || typeof value !== "object") return;
  if (Object.hasOwn(value, "__proto__")) out.push([...path, "__proto__"]);
  const children = Array.isArray(value) ? value.entries() : Object.entries(value);
  for (const [k, v] of children) findProtoKeys(v, [...path, k], out);
}
var rawKeyGuard = unknown().superRefine((raw, ctx) => {
  const found = [];
  findProtoKeys(raw, [], found);
  for (const path of found) {
    ctx.addIssue({ code: "custom", path, message: 'forbidden key "__proto__"' });
  }
});
var speciesRuleFileCoreSchema = strictObject(
  {
    /** Editor hint only; ignored by validation. */
    $schema: string2().optional(),
    schemaVersion: literal(1, { error: "schemaVersion must be 1" }),
    species: speciesIdSchema,
    names: bilingualTextSchema("names", 60),
    latin: string2(required2("latin")).trim().min(3, "latin name is too short"),
    /** `plant_catalog.name_lt` when a catalogue entry exists, else null. */
    catalogName: string2().min(1).nullable(),
    varietyGroups: array(varietyGroupSchema).max(8),
    rules: array(careRuleSchema).min(1, "a species file needs at least one rule").max(60)
  },
  required2("species rule file")
).superRefine((file, ctx) => {
  const groupIds = /* @__PURE__ */ new Set();
  file.varietyGroups.forEach((g, i) => {
    if (g.id === "*") return;
    if (groupIds.has(g.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["varietyGroups", i, "id"],
        message: `duplicate variety group id "${g.id}"`
      });
    }
    groupIds.add(g.id);
  });
  const seen = /* @__PURE__ */ new Map();
  file.rules.forEach((rule, i) => {
    const first = seen.get(rule.id);
    if (first !== void 0) {
      ctx.addIssue({
        code: "custom",
        path: ["rules", i, "id"],
        message: `duplicate rule id "${rule.id}" (first used at rules[${first}])`
      });
    } else {
      seen.set(rule.id, i);
    }
    if (!rule.id.startsWith(`${file.species}.`)) {
      ctx.addIssue({
        code: "custom",
        path: ["rules", i, "id"],
        message: `rule id "${rule.id}" must start with the species prefix "${file.species}."`
      });
    }
    rule.appliesTo.varietyGroups.forEach((g, j) => {
      if (g !== "*" && !groupIds.has(g)) {
        ctx.addIssue({
          code: "custom",
          path: ["rules", i, "appliesTo", "varietyGroups", j],
          message: `rule "${rule.id}" references unknown variety group "${g}" (declared: ${[...groupIds].join(", ") || "none"})`
        });
      }
    });
  });
});
var speciesRuleFileSchema = rawKeyGuard.pipe(speciesRuleFileCoreSchema);
var careRuleSetSchema = array(speciesRuleFileSchema).superRefine((files, ctx) => {
  const seen = /* @__PURE__ */ new Set();
  files.forEach((f, i) => {
    if (seen.has(f.species)) {
      ctx.addIssue({
        code: "custom",
        path: [i, "species"],
        message: `species "${f.species}" appears in more than one file`
      });
    }
    seen.add(f.species);
  });
});
function normalizeVarietyName(name) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}
var varietyEntrySchema = strictObject({
  name: string2(required2("variety name")).trim().min(1, "variety name must not be empty").max(80, "variety name is longer than 80 characters"),
  species: speciesIdSchema,
  /** A variety group id declared in that species' rule file. */
  group: slug("variety group"),
  aliases: array(string2().trim().min(1).max(80)).max(20).default([])
});
var varietiesFileCoreSchema = strictObject({
  $schema: string2().optional(),
  schemaVersion: literal(1, { error: "schemaVersion must be 1" }),
  varieties: array(varietyEntrySchema)
}).superRefine((file, ctx) => {
  const seen = /* @__PURE__ */ new Map();
  file.varieties.forEach((v, i) => {
    const keys = new Set(
      [v.name, ...v.aliases].map((l) => `${v.species}:${normalizeVarietyName(l)}`)
    );
    for (const key of keys) {
      const owner = seen.get(key);
      if (owner === void 0) {
        seen.set(key, { name: v.name, group: v.group });
        continue;
      }
      const label = key.slice(v.species.length + 1);
      const message2 = owner.name !== v.name ? `"${label}" (${v.species}) is already used by "${owner.name}" after case/diacritic normalisation` : owner.group !== v.group ? `"${v.name}" (${v.species}) is listed with conflicting groups "${owner.group}" and "${v.group}"` : `"${v.name}" (${v.species}) is listed more than once`;
      ctx.addIssue({ code: "custom", path: ["varieties", i, "name"], message: message2 });
      break;
    }
  });
});
var varietiesFileSchema = rawKeyGuard.pipe(varietiesFileCoreSchema);
var snapshotPlantSchema = strictObject({
  id: safeId("plant id"),
  species: plantSpeciesSchema,
  /** Free-text cultivar as entered; resolved to a group via varieties.json. */
  variety: string2().min(1).max(80).nullable(),
  /**
   * Null = unknown. Engine fallback: rules WITH an `ageYears` limit are skipped
   * with reason `age-unknown`; rules without one still apply.
   */
  plantedYear: number2().int().min(1900).max(2200).nullable().default(null),
  bedId: safeId("bed id").nullable(),
  quantity: number2().int().min(1).default(1)
});
var snapshotTaskSchema = strictObject({
  id: safeId("task id"),
  title: string2(),
  type: taskTypeSchema,
  dueDate: dateOnlySchema,
  status: _enum(["open", "done", "skipped"]),
  plantId: safeId("plant id").nullable().default(null),
  /** Set on tasks created from a proposal; basis for idempotent re-planning. */
  ruleId: string2().min(1).max(80).nullable().default(null)
});
var gardenSnapshotSchema = strictObject({
  region: regionSchema.default(DEFAULT_REGION),
  beds: array(strictObject({ id: safeId("bed id"), name: string2() })),
  plants: array(snapshotPlantSchema),
  tasks: array(snapshotTaskSchema)
});
function makeProposalId(ruleId, plantId, dueDate) {
  return `${ruleId}@${plantId}@${dueDate}`;
}
var PROPOSAL_ID = /^[a-z][a-z0-9.-]*@[A-Za-z0-9_-]{1,64}@\d{4}-\d{2}-\d{2}$/;
var proposedTaskSchema = strictObject({
  proposalId: string2().regex(PROPOSAL_ID, "proposalId must be <ruleId>@<plantId>@<yyyy-MM-dd>"),
  ruleId: string2().min(1).max(80),
  plantId: safeId("plant id"),
  bedId: safeId("bed id").nullable(),
  /** Variety when known, else the species name; for grouped display. */
  plantLabel: string2().min(1).max(120),
  type: taskTypeSchema,
  title: bilingualTextSchema("title", 80),
  /** reason + source + (for spraying) the fixed label notice. */
  notes: bilingualTextSchema("notes", 1500),
  dueDate: dateOnlySchema,
  /** Last day of the rule window for this occurrence, after any spring shift. */
  windowEnd: dateOnlySchema,
  recurrence: recurrenceSchema.nullable(),
  recurrenceEndsAt: dateOnlySchema.nullable(),
  safety: literal(SAFETY_LABEL_NOTICE).nullable(),
  source: sourceSchema
}).superRefine((t, ctx) => {
  if (t.proposalId !== makeProposalId(t.ruleId, t.plantId, t.dueDate)) {
    ctx.addIssue({
      code: "custom",
      path: ["proposalId"],
      message: `proposalId must equal ${makeProposalId(t.ruleId, t.plantId, t.dueDate)}`
    });
  }
  if (t.windowEnd < t.dueDate) {
    ctx.addIssue({ code: "custom", path: ["windowEnd"], message: "windowEnd is before dueDate" });
  }
  if (t.recurrence === null && t.recurrenceEndsAt !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["recurrenceEndsAt"],
      message: "recurrenceEndsAt requires a recurrence"
    });
  }
});
var SKIP_REASONS = [
  "no-rule-for-species",
  "variety-group-mismatch",
  "age-out-of-range",
  "age-unknown",
  "region-mismatch",
  "window-passed",
  "shift-out-of-year",
  "already-planned"
];
var skippedItemSchema = strictObject({
  plantId: safeId("plant id"),
  bedId: safeId("bed id").nullable(),
  plantLabel: string2().min(1).max(120),
  ruleId: string2().min(1).max(80).nullable(),
  reason: _enum(SKIP_REASONS),
  detail: string2().max(300).optional()
});
var planScopeSchema = strictObject({
  plantIds: array(safeId("plant id")).max(500).optional(),
  species: array(_enum(CARE_SPECIES)).max(CARE_SPECIES.length).optional(),
  taskTypes: array(taskTypeSchema).max(CARE_TASK_TYPES.length).optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional()
}).refine(
  (s) => s.from === void 0 || s.to === void 0 || s.from <= s.to,
  "scope.from is after scope.to"
);
var springOffsetDaysSchema = number2().int("springOffsetDays must be a whole number").min(-60).max(60).default(0);
function computePlanVersion(input) {
  const text = canonicalJson(input);
  let h1 = 3735928559;
  let h2 = 1103547991;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `pv1-${n.toString(16).padStart(14, "0")}`;
}
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== void 0).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}
var planVersionSchema = string2().regex(/^pv1-[0-9a-f]{14}$/, "planVersion must look like pv1-<14 hex digits>");
var carePlanResultSchema = strictObject({
  planVersion: planVersionSchema,
  proposed: array(proposedTaskSchema),
  skipped: array(skippedItemSchema),
  warnings: array(string2())
});

// src/lib/care/rules.ts
var UNMAPPED = "unmapped";
function indexBySpecies(ruleSet) {
  const index = /* @__PURE__ */ new Map();
  for (const file of ruleSet) {
    if (!index.has(file.species)) index.set(file.species, file);
  }
  return index;
}
function ruleAppliesToGroup(rule, group) {
  const groups = rule.appliesTo.varietyGroups;
  return groups.includes("*") || groups.includes(group);
}
function createVarietyResolver(varieties) {
  const byKey = /* @__PURE__ */ new Map();
  for (const entry of varieties.varieties) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = `${entry.species}:${normalizeVarietyName(label)}`;
      if (!byKey.has(key)) byKey.set(key, entry.group);
    }
  }
  return (species, variety) => variety === null ? UNMAPPED : byKey.get(`${species}:${normalizeVarietyName(variety)}`) ?? UNMAPPED;
}

// src/lib/care/demo/model.ts
var DEMO_STATE_VERSION = 1;
var MIN_YEAR = 1900;
var MAX_YEAR = 2200;
var demoDateSchema = dateOnlySchema.refine(
  (d) => d >= `${MIN_YEAR}-01-01` && d <= `${MAX_YEAR}-12-31`,
  `date must be between ${MIN_YEAR} and ${MAX_YEAR}`
);
var MAX_PLANTS = 100;
var MAX_TASKS = 1e3;
var id = (what) => string2().regex(SAFE_ID, `${what} must be 1-64 characters of A-Z a-z 0-9 _ -`);
var LOCALES = ["en", "lt"];
var demoBedSchema = strictObject({
  id: id("bed id"),
  name: string2().trim().min(1).max(80),
  sun: _enum(["full", "partial", "shade"]),
  soil: _enum(["sandy", "loam", "clay"]),
  /** Grid position and size, as in the main app's plan editor. */
  x: number2().int().min(0).max(200),
  y: number2().int().min(0).max(200),
  w: number2().int().min(1).max(50),
  h: number2().int().min(1).max(50)
});
var proposalIdSchema = string2().regex(/^[a-z][a-z0-9.-]*@[A-Za-z0-9_-]{1,64}@\d{4}-\d{2}-\d{2}$/, "invalid proposalId");
var demoTaskSchema = strictObject({
  id: id("task id"),
  title: string2().trim().min(1).max(120),
  notes: string2().max(1500).nullable(),
  type: taskTypeSchema,
  dueDate: demoDateSchema,
  status: _enum(["open", "done"]),
  /** Vilnius date the occurrence was completed; set iff `status` is "done". */
  completedOn: demoDateSchema.nullable(),
  plantId: id("plant id").nullable(),
  bedId: id("bed id").nullable(),
  recurrence: recurrenceSchema.nullable(),
  recurrenceEndsAt: demoDateSchema.nullable(),
  /** Shared by every occurrence of a recurring task; null for one-offs. */
  seriesId: id("series id").nullable(),
  ruleId: string2().min(1).max(80).nullable(),
  /** Set on tasks created by `applyPlan`; the idempotency key. */
  proposalId: proposalIdSchema.nullable()
}).superRefine((t, ctx) => {
  if (t.status === "done" !== (t.completedOn !== null)) {
    ctx.addIssue({
      code: "custom",
      path: ["completedOn"],
      message: "completedOn must be set exactly when status is done"
    });
  }
  if (t.recurrence === null && t.recurrenceEndsAt !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["recurrenceEndsAt"],
      message: "recurrenceEndsAt requires a recurrence"
    });
  }
});
var demoGardenSchema = strictObject({
  location: strictObject({ name: string2().min(1).max(80), region: regionSchema }),
  locale: _enum(LOCALES),
  /** The `today` the seed was materialised against (informational). */
  seededOn: demoDateSchema,
  /** Counter behind generated plant/task ids; only ever grows. */
  nextSeq: number2().int().min(1),
  beds: array(demoBedSchema).max(20),
  plants: array(snapshotPlantSchema).max(MAX_PLANTS),
  tasks: array(demoTaskSchema).max(MAX_TASKS)
}).superRefine((g, ctx) => {
  const dup = (label, ids) => {
    const seen = /* @__PURE__ */ new Set();
    for (const v of ids) {
      if (seen.has(v)) {
        ctx.addIssue({ code: "custom", message: `duplicate ${label} id "${v}"` });
      }
      seen.add(v);
    }
  };
  dup(
    "bed",
    g.beds.map((b) => b.id)
  );
  dup(
    "plant",
    g.plants.map((p) => p.id)
  );
  dup(
    "task",
    g.tasks.map((t) => t.id)
  );
  dup(
    "proposal",
    g.tasks.flatMap((t) => t.proposalId ? [t.proposalId] : [])
  );
  const beds = new Set(g.beds.map((b) => b.id));
  const plants = new Set(g.plants.map((p) => p.id));
  for (const p of g.plants) {
    if (p.bedId !== null && !beds.has(p.bedId)) {
      ctx.addIssue({ code: "custom", message: `plant "${p.id}" references unknown bed` });
    }
  }
  for (const t of g.tasks) {
    if (t.bedId !== null && !beds.has(t.bedId)) {
      ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown bed` });
    }
    if (t.plantId !== null && !plants.has(t.plantId)) {
      ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown plant` });
    }
  }
});
var demoEnvelopeSchema = strictObject({
  version: literal(DEMO_STATE_VERSION),
  garden: demoGardenSchema
});
var fail = (reason, detail) => detail === void 0 ? { ok: false, reason } : { ok: false, reason, detail };

// src/lib/care/demo/lifecycle.ts
var id2 = string2().regex(SAFE_ID);
function invalid(error2) {
  const issue2 = error2.issues[0];
  const field = issue2?.path.find((p) => typeof p === "string");
  const reason = field === "dueDate" || field === "recurrenceEndsAt" ? "invalid-date" : field === "recurrence" ? "invalid-recurrence" : "invalid-input";
  const where = issue2?.path.length ? `${issue2.path.join(".")}: ` : "";
  return fail(reason, `${where}${issue2?.message ?? "invalid input"}`);
}
function takeId(garden, prefix) {
  const used = /* @__PURE__ */ new Set([
    ...garden.tasks.map((t) => t.id),
    ...garden.plants.map((p) => p.id)
  ]);
  let seq = garden.nextSeq;
  while (used.has(`${prefix}-${seq}`)) seq++;
  return { garden: { ...garden, nextSeq: seq + 1 }, id: `${prefix}-${seq}` };
}
var addPlantInputSchema = strictObject({
  species: string2().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "species must be a kebab-case slug"),
  variety: string2().trim().min(1).max(80).nullish(),
  plantedYear: number2().int().min(1900).max(2200).nullish(),
  bedId: id2.nullish(),
  quantity: number2().int().min(1).max(1e4).default(1)
});
function addPlant(garden, today, input) {
  const parsed = addPlantInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  if (p.plantedYear != null && p.plantedYear > Number(today.slice(0, 4))) {
    return fail("invalid-input", "plantedYear is in the future");
  }
  if (p.bedId != null && !garden.beds.some((b) => b.id === p.bedId)) {
    return fail("unknown-bed", `bed "${p.bedId}" does not exist`);
  }
  if (garden.plants.length >= MAX_PLANTS) return fail("limit-exceeded", "too many plants");
  const { garden: next, id: plantId } = takeId(garden, "plant");
  return {
    ok: true,
    plantId,
    garden: {
      ...next,
      plants: [
        ...next.plants,
        {
          id: plantId,
          species: p.species,
          variety: p.variety ?? null,
          plantedYear: p.plantedYear ?? null,
          bedId: p.bedId ?? null,
          quantity: p.quantity
        }
      ]
    }
  };
}
var createTaskInputSchema = strictObject({
  title: string2().trim().min(1).max(120),
  notes: string2().max(1500).nullish(),
  type: taskTypeSchema,
  dueDate: demoDateSchema,
  plantId: id2.nullish(),
  bedId: id2.nullish(),
  recurrence: recurrenceSchema.nullish(),
  recurrenceEndsAt: demoDateSchema.nullish(),
  seriesId: id2.nullish(),
  ruleId: string2().min(1).max(80).nullish(),
  proposalId: proposalIdSchema.nullish()
});
var MAX_BATCH = 200;
function createTasks(garden, inputs) {
  const parsed = array(createTaskInputSchema).min(1).max(MAX_BATCH).safeParse(inputs);
  if (!parsed.success) return invalid(parsed.error);
  const seen = new Set(garden.tasks.flatMap((t) => t.proposalId ? [t.proposalId] : []));
  const skipped = [];
  const toCreate = [];
  for (const t of parsed.data) {
    if (t.proposalId != null) {
      if (seen.has(t.proposalId)) {
        skipped.push(t.proposalId);
        continue;
      }
      seen.add(t.proposalId);
    }
    toCreate.push(t);
  }
  if (garden.tasks.length + toCreate.length > MAX_TASKS) {
    return fail("limit-exceeded", `a garden holds at most ${MAX_TASKS} tasks`);
  }
  let next = garden;
  const created = [];
  const added = [];
  for (const [i, t] of toCreate.entries()) {
    if (t.recurrence != null && !isValidRule(t.recurrence)) {
      return fail("invalid-recurrence", `tasks.${i}.recurrence: not accepted by isValidRule`);
    }
    if (t.recurrenceEndsAt != null) {
      if (t.recurrence == null) {
        return fail("invalid-recurrence", `tasks.${i}.recurrenceEndsAt requires a recurrence`);
      }
      if (t.recurrenceEndsAt < t.dueDate) {
        return fail("invalid-date", `tasks.${i}.recurrenceEndsAt is before dueDate`);
      }
    }
    const plant = t.plantId == null ? null : garden.plants.find((p) => p.id === t.plantId);
    if (t.plantId != null && !plant) {
      return fail("unknown-plant", `plant "${t.plantId}" does not exist`);
    }
    if (t.bedId != null && !garden.beds.some((b) => b.id === t.bedId)) {
      return fail("unknown-bed", `bed "${t.bedId}" does not exist`);
    }
    const taken = takeId(next, "task");
    next = taken.garden;
    created.push(taken.id);
    added.push({
      id: taken.id,
      title: t.title,
      notes: t.notes ?? null,
      type: t.type,
      dueDate: t.dueDate,
      status: "open",
      completedOn: null,
      plantId: t.plantId ?? null,
      // A task on a plant sits in the plant's bed unless told otherwise.
      bedId: t.bedId ?? plant?.bedId ?? null,
      recurrence: t.recurrence ?? null,
      recurrenceEndsAt: t.recurrenceEndsAt ?? null,
      // A series needs an id from its first occurrence so "remove series" works.
      seriesId: t.seriesId ?? (t.recurrence ? taken.id : null),
      ruleId: t.ruleId ?? null,
      proposalId: t.proposalId ?? null
    });
  }
  return { ok: true, garden: { ...next, tasks: [...next.tasks, ...added] }, created, skipped };
}
function completeTask(garden, today, taskId) {
  const parsedId = id2.safeParse(taskId);
  if (!parsedId.success) return fail("invalid-input", "taskId is not a valid id");
  const task = garden.tasks.find((t) => t.id === parsedId.data);
  if (!task) return fail("not-found", `task "${parsedId.data}" does not exist`);
  if (task.status === "done") return { ok: true, garden, spawnedId: null, nextDate: null };
  let next = garden;
  const done = { ...task, status: "done", completedOn: today };
  const rawNext = nextDueDate(task.recurrence, task.dueDate, task.recurrenceEndsAt);
  const nextDate = rawNext !== null && rawNext > `${MAX_YEAR}-12-31` ? null : rawNext;
  const seriesId = task.seriesId ?? task.id;
  const duplicate = nextDate !== null && garden.tasks.some(
    (t) => t.id !== task.id && t.status === "open" && (t.seriesId ?? t.id) === seriesId && t.dueDate === nextDate
  );
  let spawned = null;
  if (nextDate !== null && !duplicate) {
    if (garden.tasks.length + 1 > MAX_TASKS) {
      return fail("limit-exceeded", `a garden holds at most ${MAX_TASKS} tasks`);
    }
    const taken = takeId(next, "task");
    next = taken.garden;
    spawned = {
      id: taken.id,
      title: task.title,
      notes: task.notes,
      type: task.type,
      dueDate: nextDate,
      status: "open",
      completedOn: null,
      plantId: task.plantId,
      bedId: task.bedId,
      recurrence: task.recurrence,
      recurrenceEndsAt: task.recurrenceEndsAt,
      seriesId,
      ruleId: task.ruleId,
      proposalId: null
    };
  }
  return {
    ok: true,
    garden: {
      ...next,
      tasks: [
        ...next.tasks.map((t) => t.id === task.id ? done : t),
        ...spawned ? [spawned] : []
      ]
    },
    spawnedId: spawned?.id ?? null,
    nextDate: spawned ? nextDate : null
  };
}
function rescheduleTask(garden, taskId, dueDate) {
  const parsedId = id2.safeParse(taskId);
  if (!parsedId.success) return fail("invalid-input", "taskId is not a valid id");
  const date2 = demoDateSchema.safeParse(dueDate);
  if (!date2.success) return fail("invalid-date", "dueDate must be a real yyyy-MM-dd date");
  const task = garden.tasks.find((t) => t.id === parsedId.data);
  if (!task) return fail("not-found", `task "${parsedId.data}" does not exist`);
  if (task.status === "done") return fail("task-done", "a completed task cannot be rescheduled");
  return {
    ok: true,
    garden: {
      ...garden,
      tasks: garden.tasks.map((t) => t.id === task.id ? { ...t, dueDate: date2.data } : t)
    }
  };
}
var removeTasksInputSchema = union([
  strictObject({ taskIds: array(id2).min(1).max(MAX_BATCH) }),
  strictObject({ seriesId: id2 })
]);
function removeTasks(garden, input) {
  const parsed = removeTasksInputSchema.safeParse(input);
  if (!parsed.success) {
    return fail("invalid-input", "give exactly one of { taskIds: string[] } or { seriesId }");
  }
  let ids;
  if ("taskIds" in parsed.data) {
    ids = new Set(parsed.data.taskIds);
    const known = new Set(garden.tasks.map((t) => t.id));
    const missing = [...ids].filter((x) => !known.has(x));
    if (missing.length) return fail("not-found", `unknown task id(s): ${missing.join(", ")}`);
  } else {
    const { seriesId } = parsed.data;
    ids = new Set(garden.tasks.filter((t) => t.seriesId === seriesId).map((t) => t.id));
    if (ids.size === 0) return fail("not-found", `series "${seriesId}" has no tasks`);
  }
  return {
    ok: true,
    garden: { ...garden, tasks: garden.tasks.filter((t) => !ids.has(t.id)) },
    removed: garden.tasks.filter((t) => ids.has(t.id)).map((t) => t.id)
  };
}
function toSnapshot(garden) {
  return gardenSnapshotSchema.parse({
    region: garden.location.region,
    beds: garden.beds.map((b) => ({ id: b.id, name: b.name })),
    plants: garden.plants,
    tasks: garden.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      type: t.type,
      dueDate: t.dueDate,
      status: t.status,
      plantId: t.plantId,
      ruleId: t.ruleId
    }))
  });
}
var proposedListSchema = array(proposedTaskSchema).max(MAX_BATCH);
function proposalsToInputs(proposed, locale) {
  return proposed.map((p) => ({
    title: p.title[locale],
    notes: p.notes[locale],
    type: p.type,
    dueDate: p.dueDate,
    plantId: p.plantId,
    bedId: p.bedId,
    recurrence: p.recurrence,
    recurrenceEndsAt: p.recurrenceEndsAt,
    ruleId: p.ruleId,
    proposalId: p.proposalId
  }));
}

// src/lib/care/agent-page.ts
var MAX_RESULT_CHARS = 6e4;
var MAX_REMEMBERED_PLANS = 16;
var DONE_TASKS_SHOWN = 20;
var refuse = (reason, field, detail) => ({
  ok: false,
  reason,
  ...field === void 0 ? {} : { field },
  ...detail === void 0 ? {} : { detail }
});
var FIELD_BY_REASON = {
  "invalid-date": "date",
  "unknown-bed": "bedId",
  "unknown-plant": "plantIds",
  "not-found": "taskId",
  "task-done": "taskId"
};
function fromState(f, field) {
  return refuse(f.reason, field ?? FIELD_BY_REASON[f.reason], f.detail);
}
var isObject2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isFail = (v) => isObject2(v) && v.ok === false;
function argsOf(raw, allowed) {
  const args = raw === void 0 || raw === null ? {} : raw;
  if (!isObject2(args)) return refuse("invalid-input", void 0, "arguments must be an object");
  const extra = Object.keys(args).find((k) => !allowed.includes(k));
  return extra === void 0 ? args : refuse("invalid-input", extra, `unknown argument "${extra}"`);
}
function stringArg(args, key, required3) {
  const v = args[key];
  if (v === void 0 || v === null) {
    return required3 ? refuse("invalid-input", key, `${key} is required`) : void 0;
  }
  return typeof v === "string" && v.length > 0 && v.length <= 200 ? v : refuse("invalid-input", key, `${key} must be a non-empty string`);
}
function stringList(args, key, allowed) {
  const v = args[key];
  if (v === void 0 || v === null) return void 0;
  if (!Array.isArray(v) || v.length === 0 || v.length > 500 || !v.every((x) => typeof x === "string")) {
    return refuse("invalid-input", key, `${key} must be a non-empty list of strings`);
  }
  if (allowed) {
    const bad = v.find((x) => !allowed.includes(x));
    if (bad !== void 0) return refuse("invalid-input", key, `${key}: "${bad}" is not allowed`);
  }
  return v;
}
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function weekdayOf(date2) {
  const [y, m, d] = date2.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
function fitToCap(items, build) {
  let kept = items;
  while (kept.length > 0 && JSON.stringify(build(kept)).length > MAX_RESULT_CHARS) {
    kept = kept.slice(0, Math.floor(kept.length * 0.8));
  }
  return { kept, omitted: items.length - kept.length };
}
function createGardenPage(options) {
  const { state, rules } = options;
  const resolveVariety = createVarietyResolver(options.varieties);
  const plans = /* @__PURE__ */ new Map();
  let latestVersion = null;
  const previewListeners = /* @__PURE__ */ new Set();
  const varietyGroups = [
    ...new Set(rules.flatMap((f) => f.rules.flatMap((r) => r.appliesTo.varietyGroups)))
  ].filter((g) => g !== "*").sort();
  const locale = () => state.getState().garden.locale;
  const guarded = (fn) => {
    try {
      return fn();
    } catch (error2) {
      return refuse("internal", void 0, error2 instanceof Error ? error2.message : "unexpected");
    }
  };
  const rememberPlan = (version2, plan) => {
    plans.delete(version2);
    plans.set(version2, plan);
    while (plans.size > MAX_REMEMBERED_PLANS) {
      const oldest = plans.keys().next().value;
      if (oldest === void 0) break;
      plans.delete(oldest);
    }
  };
  const taskView = (t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    dueDate: t.dueDate,
    status: t.status,
    completedOn: t.completedOn,
    plantId: t.plantId,
    bedId: t.bedId,
    recurrence: t.recurrence,
    ruleId: t.ruleId
  });
  const ruleView = (species, rule, lang) => ({
    id: rule.id,
    species,
    taskType: rule.taskType,
    varietyGroups: rule.appliesTo.varietyGroups,
    ageYears: rule.appliesTo.ageYears ?? null,
    window: rule.window,
    recurrence: rule.recurrence,
    title: rule.title[lang],
    reason: rule.reason[lang],
    source: { title: rule.source.title, url: rule.source.url, retrieved: rule.source.retrieved },
    safetyNotice: rule.taskType === "spraying" ? SPRAYING_LABEL_NOTICE[lang] : null
  });
  const reasonByRuleId = new Map(
    rules.flatMap((f) => f.rules.map((r) => [r.id, r.reason]))
  );
  const proposalView = (p, lang) => ({
    proposalId: p.proposalId,
    ruleId: p.ruleId,
    plantId: p.plantId,
    plantLabel: p.plantLabel,
    bedId: p.bedId,
    type: p.type,
    title: p.title[lang],
    dueDate: p.dueDate,
    windowEnd: p.windowEnd,
    recurrence: p.recurrence,
    recurrenceEndsAt: p.recurrenceEndsAt,
    source: p.source.title,
    safetyNotice: p.safety === null ? null : SPRAYING_LABEL_NOTICE[lang]
  });
  function resolveSelection(raw) {
    const args = argsOf(raw, ["planVersion", "selectedProposalIds"]);
    if (isFail(args)) return args;
    const version2 = planVersionSchema.safeParse(args.planVersion);
    if (!version2.success) return refuse("invalid-input", "planVersion", "planVersion is malformed");
    const plan = plans.get(version2.data);
    if (!plan) {
      return refuse(
        "unknown-plan",
        "planVersion",
        "no preview with this planVersion; call preview_care_plan again"
      );
    }
    const ids = stringList(args, "selectedProposalIds");
    if (isFail(ids)) return ids;
    let chosen = plan.proposed;
    if (ids !== void 0) {
      const known = new Map(plan.proposed.map((p) => [p.proposalId, p]));
      const missing = ids.find((id4) => !known.has(id4));
      if (missing !== void 0) {
        return refuse(
          "unknown-proposal",
          "selectedProposalIds",
          `"${missing}" is not in this plan`
        );
      }
      chosen = [...new Set(ids)].map((id4) => known.get(id4));
    }
    if (chosen.length > MAX_BATCH) {
      return refuse(
        "limit-exceeded",
        "selectedProposalIds",
        `a plan applies at most ${MAX_BATCH} tasks at once; pass selectedProposalIds or narrow the preview scope`
      );
    }
    return { version: version2.data, plan, chosen };
  }
  function review(raw) {
    const sel = resolveSelection(raw);
    if (isFail(sel)) return sel;
    const existing = new Set(
      state.getState().garden.tasks.flatMap((t) => t.proposalId ? [t.proposalId] : [])
    );
    const pending = sel.chosen.filter((p) => !existing.has(p.proposalId));
    if (pending.length > 0) {
      const current = state.currentPlanVersion(sel.plan.ctx);
      if (!current.ok) return fromState(current);
      if (current.planVersion !== sel.version) {
        return refuse(
          "stale-plan",
          "planVersion",
          "the garden changed since this plan was built; call preview_care_plan again"
        );
      }
    }
    return { ...sel, pending };
  }
  function reviewForDialog(raw) {
    return guarded(() => {
      const r = review(raw);
      if (isFail(r)) return r;
      const lang = locale();
      return {
        ok: true,
        count: r.pending.length,
        alreadyApplied: r.chosen.length - r.pending.length,
        // The reason is only here (not in previews) so the dialog can show why each task is added.
        tasks: r.pending.map((p) => ({
          ...proposalView(p, lang),
          reason: reasonByRuleId.get(p.ruleId)?.[lang] ?? "",
          sourceUrl: p.source.url
        }))
      };
    });
  }
  return {
    /** Facts the action schemas are built from (enums from real data). */
    schemaFacts() {
      return {
        species: [...CARE_SPECIES],
        taskTypes: [...CARE_TASK_TYPES],
        varietyGroups,
        bedIds: state.getState().garden.beds.map((b) => b.id)
      };
    },
    getGardenState() {
      return guarded(() => {
        const view = state.getState();
        const g = view.garden;
        const year = Number(view.today.slice(0, 4));
        const base = {
          ok: true,
          today: view.today,
          todayWeekday: weekdayOf(view.today),
          locale: g.locale,
          location: g.location,
          taskTypes: [...CARE_TASK_TYPES],
          beds: g.beds.map(({ id: id4, name, sun, soil }) => ({ id: id4, name, sun, soil })),
          plants: g.plants.map((p) => ({
            id: p.id,
            species: p.species,
            variety: p.variety,
            varietyGroup: resolveVariety(p.species, p.variety),
            plantedYear: p.plantedYear,
            ageYears: p.plantedYear === null ? null : Math.max(0, year - p.plantedYear),
            bedId: p.bedId,
            quantity: p.quantity
          })),
          taskCounts: {
            open: g.tasks.filter((t) => t.status === "open").length,
            done: g.tasks.filter((t) => t.status === "done").length
          }
        };
        const open2 = g.tasks.filter((t) => t.status === "open").sort((a, b) => a.dueDate + a.id < b.dueDate + b.id ? -1 : 1);
        const done = g.tasks.filter((t) => t.status === "done").sort((a, b) => (b.completedOn ?? "") < (a.completedOn ?? "") ? -1 : 1).slice(0, DONE_TASKS_SHOWN);
        const { kept, omitted } = fitToCap([...open2, ...done], (items) => ({
          ...base,
          tasks: items.map(taskView),
          tasksOmitted: 0
        }));
        return { ...base, tasks: kept.map(taskView), tasksOmitted: omitted };
      });
    },
    listCareRules(raw) {
      return guarded(() => {
        const args = argsOf(raw, ["species", "varietyGroup", "taskType", "month"]);
        if (isFail(args)) return args;
        const species = stringArg(args, "species", false);
        if (isFail(species)) return species;
        if (species !== void 0 && !CARE_SPECIES.includes(species)) {
          return refuse("unknown-species", "species", `"${species}" is not a supported species`);
        }
        const group = stringArg(args, "varietyGroup", false);
        if (isFail(group)) return group;
        const taskType = stringArg(args, "taskType", false);
        if (isFail(taskType)) return taskType;
        if (taskType !== void 0 && !CARE_TASK_TYPES.includes(taskType)) {
          return refuse("invalid-input", "taskType", `"${taskType}" is not a task type`);
        }
        const month = args.month;
        if (month !== void 0 && month !== null) {
          if (typeof month !== "number" || !Number.isInteger(month) || month < 1 || month > 12) {
            return refuse("invalid-input", "month", "month must be an integer 1-12");
          }
        }
        const lang = locale();
        const matches = rules.filter((f) => species === void 0 || f.species === species).flatMap((f) => f.rules.map((r) => ({ species: f.species, rule: r }))).filter(({ rule }) => {
          if (taskType !== void 0 && rule.taskType !== taskType) return false;
          if (group !== void 0) {
            const g = rule.appliesTo.varietyGroups;
            if (!g.includes("*") && !g.includes(group)) return false;
          }
          if (typeof month === "number") {
            const from = Number(rule.window.from.slice(0, 2));
            const to = Number(rule.window.to.slice(0, 2));
            if (month < from || month > to) return false;
          }
          return true;
        }).map(({ species: s, rule }) => ruleView(s, rule, lang));
        if (matches.length === 0) {
          return {
            ok: true,
            rules: [],
            note: "No care rule matches these filters. Do not invent one; tell the visitor none exists."
          };
        }
        const { kept, omitted } = fitToCap(matches, (items) => ({
          ok: true,
          rules: items,
          omitted: 0
        }));
        return {
          ok: true,
          rules: kept,
          ...omitted > 0 ? {
            omitted,
            note: "Too many rules to list; narrow the filters (species, taskType, month)."
          } : {}
        };
      });
    },
    previewCarePlan(raw) {
      return guarded(() => {
        const args = argsOf(raw, ["plantIds", "species", "taskTypes", "from", "to"]);
        if (isFail(args)) return args;
        const plantIds = stringList(args, "plantIds");
        if (isFail(plantIds)) return plantIds;
        const species = stringList(args, "species", CARE_SPECIES);
        if (isFail(species)) return species;
        const taskTypes = stringList(args, "taskTypes", CARE_TASK_TYPES);
        if (isFail(taskTypes)) return taskTypes;
        const from = stringArg(args, "from", false);
        if (isFail(from)) return from;
        const to = stringArg(args, "to", false);
        if (isFail(to)) return to;
        if (plantIds) {
          const known = new Set(state.getState().garden.plants.map((p) => p.id));
          const unknown2 = plantIds.find((id4) => !known.has(id4));
          if (unknown2 !== void 0) {
            return refuse("unknown-plant", "plantIds", `plant "${unknown2}" does not exist`);
          }
        }
        const scopeInput = {};
        if (plantIds) scopeInput.plantIds = plantIds;
        if (species) scopeInput.species = species;
        if (taskTypes) scopeInput.taskTypes = taskTypes;
        if (from) scopeInput.from = from;
        if (to) scopeInput.to = to;
        const parsed = planScopeSchema.safeParse(scopeInput);
        if (!parsed.success) {
          const issue2 = parsed.error.issues[0];
          const key = issue2?.path[0];
          const field = typeof key === "string" ? key : void 0;
          return refuse(
            field === "from" || field === "to" || field === void 0 ? "invalid-date" : "invalid-input",
            field,
            issue2?.message
          );
        }
        const scope = parsed.data;
        const ctx = { rules, scope };
        const out = state.plan({ ...ctx, resolveVariety });
        if (!out.ok) return fromState(out);
        const { plan } = out;
        rememberPlan(plan.planVersion, { ctx, proposed: plan.proposed });
        latestVersion = plan.planVersion;
        const lang = locale();
        const head = { ok: true, planVersion: plan.planVersion, scope };
        const skippedByReason = {};
        for (const k of plan.skipped)
          skippedByReason[k.reason] = (skippedByReason[k.reason] ?? 0) + 1;
        const warnings = plan.warnings.slice(0, 30).map((w) => w.slice(0, 300));
        const allViews = plan.proposed.map((p) => proposalView(p, lang));
        let nP = allViews.length;
        let nS = plan.skipped.length;
        const build = () => ({
          ...head,
          proposedCount: plan.proposed.length,
          proposed: allViews.slice(0, nP),
          skippedCount: plan.skipped.length,
          skippedByReason,
          skipped: plan.skipped.slice(0, nS),
          warnings,
          ...nP < allViews.length || nS < plan.skipped.length ? {
            proposedOmitted: allViews.length - nP,
            skippedOmitted: plan.skipped.length - nS,
            note: "Lists are shortened to the earliest items; apply_care_plan still applies the whole plan unless selectedProposalIds is given."
          } : {}
        });
        while (JSON.stringify(build()).length > MAX_RESULT_CHARS && (nP > 0 || nS > 0)) {
          const pBytes = JSON.stringify(allViews.slice(0, nP)).length;
          const sBytes = JSON.stringify(plan.skipped.slice(0, nS)).length;
          if (nS > 0 && (sBytes >= pBytes || nP === 0)) nS = Math.floor(nS * 0.8);
          else nP = Math.floor(nP * 0.8);
        }
        const result = build();
        for (const listener of [...previewListeners]) {
          try {
            listener();
          } catch (error2) {
            console.error("Plan preview listener failed", error2);
          }
        }
        return result;
      });
    },
    /**
     * The newest preview as the plan table shows it: exactly what `reviewApplyCarePlan` returns
     * for that plan (the same data the confirmation dialog lists), or null before any preview.
     */
    latestPlanReview() {
      if (latestVersion === null) return null;
      const review2 = reviewForDialog({ planVersion: latestVersion });
      if (!review2.ok && review2.reason === "limit-exceeded") {
        return {
          ...review2,
          planSize: plans.get(latestVersion)?.proposed.length ?? 0,
          limit: MAX_BATCH
        };
      }
      return review2;
    },
    /** Calls `listener` after every successful preview. Returns the function that stops it. */
    onPreview(listener) {
      previewListeners.add(listener);
      return () => previewListeners.delete(listener);
    },
    addPlant(raw) {
      return guarded(() => {
        const args = argsOf(raw, ["bedId", "species", "variety", "plantedYear", "quantity"]);
        if (isFail(args)) return args;
        const species = stringArg(args, "species", true);
        if (isFail(species) || species === void 0) return species ?? refuse("internal");
        if (!CARE_SPECIES.includes(species)) {
          return refuse("unknown-species", "species", `"${species}" is not a supported species`);
        }
        const bedId = stringArg(args, "bedId", true);
        if (isFail(bedId)) return bedId;
        const variety = stringArg(args, "variety", false);
        if (isFail(variety)) return variety;
        const out = state.addPlant({
          species,
          bedId,
          variety: variety ?? null,
          plantedYear: args.plantedYear ?? null,
          quantity: args.quantity ?? 1
        });
        if (!out.ok) {
          const field = /^(\w+)(?::| is )/.exec(out.detail ?? "")?.[1];
          return fromState(out, out.reason === "invalid-input" ? field : void 0);
        }
        const plant = state.getState().garden.plants.find((p) => p.id === out.plantId);
        if (!plant) return refuse("internal", void 0, "the new plant was not found");
        const varietyGroup = resolveVariety(plant.species, plant.variety);
        return {
          ok: true,
          plant: { ...plant, varietyGroup },
          ...varietyGroup === "unmapped" ? {
            note: "This variety is not in the variety list, so only rules for all varieties apply."
          } : {}
        };
      });
    },
    completeTask(raw) {
      return guarded(() => {
        const args = argsOf(raw, ["taskId"]);
        if (isFail(args)) return args;
        const taskId = stringArg(args, "taskId", true);
        if (isFail(taskId) || taskId === void 0) return taskId ?? refuse("internal");
        const before = state.getState().garden.tasks.find((t) => t.id === taskId);
        if (before?.status === "done") {
          return { ok: true, alreadyDone: true, task: taskView(before), next: null };
        }
        const out = state.completeTask(taskId);
        if (!out.ok) return fromState(out);
        const tasks = state.getState().garden.tasks;
        const task = tasks.find((t) => t.id === taskId);
        const next = out.spawnedId ? tasks.find((t) => t.id === out.spawnedId) : void 0;
        return {
          ok: true,
          alreadyDone: false,
          task: task ? taskView(task) : null,
          next: next ? taskView(next) : null
        };
      });
    },
    rescheduleTask(raw) {
      return guarded(() => {
        const args = argsOf(raw, ["taskId", "date"]);
        if (isFail(args)) return args;
        const taskId = stringArg(args, "taskId", true);
        if (isFail(taskId) || taskId === void 0) return taskId ?? refuse("internal");
        const date2 = stringArg(args, "date", true);
        if (isFail(date2)) return date2;
        const out = state.rescheduleTask(taskId, date2);
        if (!out.ok) return fromState(out);
        const task = state.getState().garden.tasks.find((t) => t.id === taskId);
        return { ok: true, task: task ? taskView(task) : null };
      });
    },
    /**
     * Read-only pre-check for `apply_care_plan`; the confirmation dialog calls
     * it before opening (spec §6.4) and `applyCarePlan` runs the same check
     * first. Returns exactly the tasks an apply would create, or the refusal.
     */
    reviewApplyCarePlan: reviewForDialog,
    /** Creates the previewed tasks. All or nothing; idempotent per `planVersion`. */
    applyCarePlan(raw) {
      return guarded(() => {
        const r = review(raw);
        if (isFail(r)) return r;
        const out = state.applyPlan(r.chosen, r.version, r.plan.ctx);
        if (!out.ok) return fromState(out, out.reason === "stale-plan" ? "planVersion" : void 0);
        const created = new Set(out.created);
        const tasks = state.getState().garden.tasks.filter((t) => created.has(t.id)).map(taskView);
        return {
          ok: true,
          createdCount: out.created.length,
          createdTaskIds: out.created,
          alreadyApplied: out.alreadyApplied.length,
          tasks
        };
      });
    }
  };
}

// src/lib/dates.ts
var APP_TIME_ZONE = "Europe/Vilnius";
function todayInAppZone(now = /* @__PURE__ */ new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}
function addDaysIso(isoDate, days) {
  return format(addDays(parseISO(isoDate), days), "yyyy-MM-dd");
}

// src/lib/care/demo/seed.ts
var id3 = (what) => string2().regex(SAFE_ID, `${what} is not a safe id`);
var offset = number2().int().min(-3650).max(3650);
var seedBedSchema = demoBedSchema.extend({ name: bilingualTextSchema("bed name", 80) });
var seedPlantSchema = strictObject({
  id: id3("plant id"),
  species: string2().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
  variety: string2().min(1).max(80).nullable(),
  /** Years before the current year; becomes `plantedYear = year(today) - ageYears`. */
  ageYears: number2().int().min(0).max(100),
  bedId: id3("bed id"),
  quantity: number2().int().min(1).default(1)
});
var seedTaskSchema = strictObject({
  id: id3("task id"),
  title: bilingualTextSchema("task title", 120),
  notes: bilingualTextSchema("task notes", 1500).nullable().default(null),
  type: taskTypeSchema,
  /** Days from `today` (negative = past). */
  dueOffsetDays: offset,
  status: _enum(["open", "done"]),
  plantId: id3("plant id").nullable().default(null),
  bedId: id3("bed id").nullable().default(null),
  recurrence: recurrenceSchema.nullable().default(null),
  recurrenceEndsOffsetDays: offset.nullable().default(null),
  /** Series ids are written explicitly so the seed is reviewable. */
  seriesId: id3("series id").nullable().default(null)
}).superRefine((t, ctx) => {
  if (t.recurrence && !isValidRule(t.recurrence)) {
    ctx.addIssue({ code: "custom", path: ["recurrence"], message: "invalid recurrence" });
  }
  if (t.recurrence !== null && t.seriesId === null) {
    ctx.addIssue({
      code: "custom",
      path: ["seriesId"],
      message: "recurring task needs seriesId"
    });
  }
  if (t.recurrenceEndsOffsetDays !== null && t.recurrence === null) {
    ctx.addIssue({
      code: "custom",
      path: ["recurrenceEndsOffsetDays"],
      message: "recurrenceEndsOffsetDays requires a recurrence"
    });
  }
  if (t.recurrenceEndsOffsetDays !== null && t.recurrenceEndsOffsetDays < t.dueOffsetDays) {
    ctx.addIssue({
      code: "custom",
      path: ["recurrenceEndsOffsetDays"],
      message: "recurrence ends before the task is due"
    });
  }
});
var demoSeedSchema = strictObject({
  $schema: string2().optional(),
  schemaVersion: literal(1),
  location: strictObject({ name: string2().min(1).max(80), region: regionSchema }),
  beds: array(seedBedSchema).min(4).max(6),
  plants: array(seedPlantSchema).min(10).max(14),
  tasks: array(seedTaskSchema).max(40)
}).superRefine((s, ctx) => {
  const beds = new Set(s.beds.map((b) => b.id));
  const plants = new Set(s.plants.map((p) => p.id));
  const dup = (label, ids) => {
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: `duplicate ${label} ids in seed` });
    }
  };
  dup(
    "bed",
    s.beds.map((b) => b.id)
  );
  dup(
    "plant",
    s.plants.map((p) => p.id)
  );
  dup(
    "task",
    s.tasks.map((t) => t.id)
  );
  for (const p of s.plants) {
    if (!beds.has(p.bedId)) {
      ctx.addIssue({ code: "custom", message: `plant "${p.id}" references unknown bed` });
    }
  }
  for (const t of s.tasks) {
    if (t.bedId !== null && !beds.has(t.bedId)) {
      ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown bed` });
    }
    if (t.plantId !== null && !plants.has(t.plantId)) {
      ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown plant` });
    }
  }
});
function materialiseSeed(seedInput, today, locale) {
  const seed = demoSeedSchema.parse(seedInput);
  dateOnlySchema.parse(today);
  const year = Number(today.slice(0, 4));
  const beds = seed.beds.map((b) => ({ ...b, name: b.name[locale] }));
  const plants = seed.plants.map((p) => ({
    id: p.id,
    species: p.species,
    variety: p.variety,
    plantedYear: year - p.ageYears,
    bedId: p.bedId,
    quantity: p.quantity
  }));
  const tasks = seed.tasks.map((t) => {
    const dueDate = addDaysIso(today, t.dueOffsetDays);
    return {
      id: t.id,
      title: t.title[locale],
      notes: t.notes ? t.notes[locale] : null,
      type: t.type,
      dueDate,
      status: t.status,
      // A done task counts as completed on its due date, so history is stable.
      completedOn: t.status === "done" ? dueDate : null,
      plantId: t.plantId,
      bedId: t.bedId ?? plants.find((p) => p.id === t.plantId)?.bedId ?? null,
      recurrence: t.recurrence,
      recurrenceEndsAt: t.recurrenceEndsOffsetDays === null ? null : addDaysIso(today, t.recurrenceEndsOffsetDays),
      seriesId: t.seriesId,
      ruleId: null,
      proposalId: null
    };
  });
  return demoGardenSchema.parse({
    location: seed.location,
    locale,
    seededOn: today,
    nextSeq: 1,
    beds,
    plants,
    tasks
  });
}

// src/lib/care/demo/storage.ts
var DEMO_STORAGE_KEY = "garden-journal.demo-garden";
function browserStorage() {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = `${DEMO_STORAGE_KEY}.probe`;
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}
var MIGRATIONS = {};
function parseStored(raw, migrations = MIGRATIONS, currentVersion = DEMO_STATE_VERSION) {
  if (raw === null) return { kind: "empty" };
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  let envelope = value;
  const version2 = envelope.version;
  if (typeof version2 !== "number" || !Number.isInteger(version2) || version2 < 0) {
    return { kind: "reset", notice: "storage-corrupt" };
  }
  if (version2 > currentVersion) return { kind: "reset", notice: "storage-outdated" };
  for (let v = version2; v < currentVersion; v++) {
    const step = migrations[v];
    if (!step) return { kind: "reset", notice: "storage-outdated" };
    try {
      const next = step(envelope);
      if (next === null || typeof next !== "object" || Array.isArray(next)) {
        return { kind: "reset", notice: "storage-corrupt" };
      }
      envelope = { ...next, version: v + 1 };
    } catch {
      return { kind: "reset", notice: "storage-corrupt" };
    }
  }
  const parsed = demoEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) return { kind: "reset", notice: "storage-corrupt" };
  return { kind: "loaded", garden: parsed.data.garden };
}
function serialize(garden) {
  return JSON.stringify({ version: DEMO_STATE_VERSION, garden });
}

// src/lib/care/plan.ts
var NOTES_MAX = 1500;
var DAY_MS = 864e5;
function toUtc(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function fromUtc(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function addDays2(iso, days) {
  return fromUtc(toUtc(iso) + days * DAY_MS);
}
function clampToYear(iso, year) {
  const lo = `${year}-01-01`;
  const hi = `${year}-12-31`;
  return iso < lo ? lo : iso > hi ? hi : iso;
}
function addMonths2(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = total % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const pad = (n, w) => String(n).padStart(w, "0");
  return `${pad(ty, 4)}-${pad(tm + 1, 2)}-${pad(Math.min(d, lastDay), 2)}`;
}
var MAX_PLAN_MONTHS = 12;
function clampedPeriodEnd(today, scopeTo) {
  if (scopeTo === void 0) return null;
  const horizon = addMonths2(today, MAX_PLAN_MONTHS);
  return scopeTo > horizon ? horizon : null;
}
function planVersionFor(input) {
  const { today, scope } = input;
  const scopeParsed = planScopeSchema.parse(scope ?? {});
  const clampedTo = clampedPeriodEnd(today, scopeParsed.to);
  return computePlanVersion({
    today,
    scope: scope ?? {},
    ...clampedTo === null ? {} : { clampedTo },
    springOffsetDays: springOffsetDaysSchema.parse(input.springOffsetDays),
    garden: input.garden,
    rules: input.rules
  });
}
var maxDate = (a, b) => a > b ? a : b;
var minDate = (a, b) => a < b ? a : b;
function plantLabelOf(plant) {
  return plant.variety ?? plant.species;
}
function buildNotes(rule) {
  const build = (lang, withUrl) => {
    const s = rule.source;
    const label = lang === "en" ? "Source" : "\u0160altinis";
    const ref = withUrl ? `${s.title}, ${s.url}, ${s.retrieved}` : `${s.title}, ${s.retrieved}`;
    const parts = [rule.reason[lang], `${label}: ${ref}`];
    if (rule.taskType === "spraying") parts.push(SPRAYING_LABEL_NOTICE[lang]);
    return parts.join("\n\n");
  };
  const fit = (lang) => {
    const full = build(lang, true);
    return full.length <= NOTES_MAX ? full : build(lang, false);
  };
  return { en: fit("en"), lt: fit("lt") };
}
function hasRepeatInsideWindow(rule) {
  const r = rule.recurrence;
  return r !== null && !(r.freq === "monthly" && r.interval >= 12);
}
var cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function sortStable(rows) {
  return rows.sort((x, y) => {
    for (let i = 0; i < x.keys.length; i++) {
      const c = cmp(x.keys[i], y.keys[i]);
      if (c !== 0) return c;
    }
    return 0;
  }).map((r) => r.item);
}
function buildCarePlan(input) {
  const { garden, rules, today, scope, resolveVariety } = input;
  const springOffsetDays = springOffsetDaysSchema.parse(input.springOffsetDays);
  dateOnlySchema.parse(today);
  const scopeParsed = planScopeSchema.parse(scope ?? {});
  const year = Number(today.slice(0, 4));
  const yearEnd = `${year}-12-31`;
  const warnings = /* @__PURE__ */ new Set();
  const from = maxDate(scopeParsed.from ?? today, today);
  const hasPeriod = scopeParsed.from !== void 0 || scopeParsed.to !== void 0;
  const clampedTo = clampedPeriodEnd(today, scopeParsed.to);
  const to = scopeParsed.to === void 0 ? yearEnd : minDate(scopeParsed.to, clampedTo ?? scopeParsed.to);
  let excludedAfterTo = 0;
  if (clampedTo !== null) {
    warnings.add(
      `scope-clamped: a period may end at most ${MAX_PLAN_MONTHS} months from today; scope.to was limited to ${clampedTo}`
    );
  }
  if (scopeParsed.from !== void 0 && scopeParsed.from > to) {
    warnings.add(
      `scope-outside-horizon: scope.from ${scopeParsed.from} is after the end of the period (${to}); nothing can be planned`
    );
  }
  const lastYear = Number(to.slice(0, 4));
  const speciesFilter = scopeParsed.species ? new Set(scopeParsed.species) : null;
  const typeFilter = scopeParsed.taskTypes ? new Set(scopeParsed.taskTypes) : null;
  const plantFilter = scopeParsed.plantIds ? new Set(scopeParsed.plantIds) : null;
  if (plantFilter) {
    const known = new Set(garden.plants.map((p) => p.id));
    for (const id4 of [...plantFilter].sort()) {
      if (!known.has(id4)) warnings.add(`scope-unknown-plant: plantId "${id4}" is not in the garden`);
    }
  }
  const planned = /* @__PURE__ */ new Set();
  for (const t of garden.tasks) {
    if (t.ruleId !== null && t.plantId !== null) {
      planned.add(`${t.ruleId}@${t.plantId}@${t.dueDate.slice(0, 4)}`);
    }
  }
  const speciesIndex = indexBySpecies(rules);
  const proposed = [];
  const skipped = [];
  const skip = (plant, ruleId, reason, detail) => {
    const item = {
      plantId: plant.id,
      bedId: plant.bedId,
      plantLabel: plantLabelOf(plant),
      ruleId,
      reason,
      ...detail === void 0 ? {} : { detail }
    };
    skipped.push({
      item,
      keys: [plant.species, item.plantLabel, plant.id, ruleId ?? "", reason]
    });
  };
  for (const plant of garden.plants) {
    if (plantFilter && !plantFilter.has(plant.id)) continue;
    if (speciesFilter && !speciesFilter.has(plant.species)) continue;
    const file = speciesIndex.get(plant.species);
    if (!file) {
      warnings.add(`unknown-species: no care rules for species "${plant.species}"`);
      skip(plant, null, "no-rule-for-species", `No care rules for species "${plant.species}"`);
      continue;
    }
    const group = resolveVariety ? resolveVariety(plant.species, plant.variety) : UNMAPPED;
    if (group === UNMAPPED && plant.variety !== null) {
      warnings.add(
        `variety-unmapped: ${plant.species} variety "${plant.variety}" is not mapped to a variety group; only rules for all varieties apply`
      );
    }
    for (const rule of file.rules) {
      if (typeFilter && !typeFilter.has(rule.taskType)) continue;
      if (!rule.appliesTo.regions.includes(garden.region)) {
        skip(
          plant,
          rule.id,
          "region-mismatch",
          `Rule is for ${rule.appliesTo.regions.join(", ")}; garden is ${garden.region}`
        );
        continue;
      }
      if (!ruleAppliesToGroup(rule, group)) {
        skip(
          plant,
          rule.id,
          "variety-group-mismatch",
          group === UNMAPPED ? `Rule is for variety groups ${rule.appliesTo.varietyGroups.join(", ")}; the variety is not mapped` : `Rule is for variety groups ${rule.appliesTo.varietyGroups.join(", ")}; the plant is in "${group}"`
        );
        continue;
      }
      for (let planYear = year; planYear <= lastYear; planYear++) {
        if (planYear > year && !(hasPeriod && from <= `${planYear}-12-31` && to >= `${planYear}-01-01`)) {
          continue;
        }
        const yearStart = `${planYear}-01-01`;
        const planYearEnd = `${planYear}-12-31`;
        const age = plant.plantedYear === null ? null : planYear - plant.plantedYear;
        const limit = rule.appliesTo.ageYears;
        if (limit) {
          if (age === null) {
            skip(plant, rule.id, "age-unknown", "Rule has an age limit and plantedYear is unknown");
            continue;
          }
          if (limit.min !== void 0 && age < limit.min || limit.max !== void 0 && age > limit.max) {
            skip(
              plant,
              rule.id,
              "age-out-of-range",
              `Plant age is ${age} years${planYear === year ? "" : ` in ${planYear}`}; rule needs ${limit.min ?? 0}-${limit.max ?? "any"}`
            );
            continue;
          }
        }
        if (planned.has(`${rule.id}@${plant.id}@${planYear}`)) {
          skip(
            plant,
            rule.id,
            "already-planned",
            `A task for this rule already exists in ${planYear}`
          );
          continue;
        }
        const shift = rule.springShiftable ? springOffsetDays : 0;
        const rawStart = addDays2(`${planYear}-${rule.window.from}`, shift);
        const rawEnd = addDays2(`${planYear}-${rule.window.to}`, shift);
        if (rawStart > planYearEnd || rawEnd < yearStart) {
          warnings.add(
            `shift-out-of-year: rule "${rule.id}" moves entirely outside ${planYear} with springOffsetDays ${springOffsetDays}`
          );
          skip(
            plant,
            rule.id,
            "shift-out-of-year",
            `Shifted window ${rawStart}..${rawEnd} is outside ${planYear}`
          );
          continue;
        }
        const start = clampToYear(rawStart, planYear);
        const end = clampToYear(rawEnd, planYear);
        if (end < today) {
          skip(plant, rule.id, "window-passed", `Window ended ${end}`);
          continue;
        }
        const dueDate = maxDate(maxDate(start, today), from);
        if (dueDate > end) continue;
        if (dueDate > to) {
          excludedAfterTo++;
          continue;
        }
        const task = {
          proposalId: makeProposalId(rule.id, plant.id, dueDate),
          ruleId: rule.id,
          plantId: plant.id,
          bedId: plant.bedId,
          plantLabel: plantLabelOf(plant),
          type: rule.taskType,
          title: { ...rule.title },
          notes: buildNotes(rule),
          dueDate,
          windowEnd: end,
          recurrence: rule.recurrence ? structuredClone(rule.recurrence) : null,
          recurrenceEndsAt: hasRepeatInsideWindow(rule) ? end : null,
          safety: rule.safety,
          source: { ...rule.source }
        };
        proposed.push({
          item: task,
          keys: [dueDate, plant.species, task.plantLabel, rule.id, plant.id]
        });
      }
    }
  }
  if (scopeParsed.to !== void 0 && excludedAfterTo > 0) {
    warnings.add(`scope-excluded: ${excludedAfterTo} task(s) after ${to}`);
  }
  return {
    // Defaults are normalised first so `undefined` and `{}` / `0` hash alike.
    planVersion: planVersionFor({ garden, rules, today, scope, springOffsetDays }),
    proposed: sortStable(proposed),
    skipped: sortStable(skipped),
    warnings: [...warnings].sort(cmp)
  };
}

// src/lib/care/demo/store.ts
var MAX_TODAY = "2100-12-31";
var FALLBACK_TODAY = "2000-01-01";
function createDemoState(options) {
  const key = options.storageKey ?? DEMO_STORAGE_KEY;
  const migrations = options.migrations ?? MIGRATIONS;
  const storage = options.storage === void 0 ? browserStorage() : options.storage;
  let notice = storage ? null : "storage-unavailable";
  const todayNow = () => {
    const t = dateOnlySchema.parse(options.today());
    if (t < `${MIN_YEAR}-01-01` || t > MAX_TODAY) throw new RangeError("today is out of range");
    return t;
  };
  let lastGoodToday = FALLBACK_TODAY;
  const safeToday = () => {
    try {
      lastGoodToday = todayNow();
    } catch {
      notice = notice ?? "clock-invalid";
    }
    return lastGoodToday;
  };
  const seedGarden = (locale) => materialiseSeed(options.seed, safeToday(), locale);
  let persistent = storage !== null;
  let lastRaw;
  const listeners = /* @__PURE__ */ new Set();
  const read = () => {
    if (!storage) return "error";
    try {
      return storage.getItem(key);
    } catch {
      return "error";
    }
  };
  const persist = (g) => {
    if (!storage) return;
    try {
      const raw = serialize(g);
      storage.setItem(key, raw);
      lastRaw = raw;
      persistent = true;
    } catch {
      persistent = false;
      lastRaw = void 0;
      notice = "storage-write-failed";
    }
  };
  const loadInitial = () => {
    const locale = options.locale ?? "en";
    const raw = read();
    if (raw === "error") {
      persistent = false;
      notice = "storage-unavailable";
      return seedGarden(locale);
    }
    const outcome = parseStored(raw, migrations);
    lastRaw = raw;
    if (outcome.kind === "loaded") return outcome.garden;
    const fresh = seedGarden(locale);
    if (outcome.kind === "reset") notice = outcome.notice;
    persist(fresh);
    return fresh;
  };
  let garden = loadInitial();
  const refresh = () => {
    if (!storage || !persistent) return;
    const raw = read();
    if (raw === "error" || raw === lastRaw) return;
    const outcome = parseStored(raw, migrations);
    lastRaw = raw;
    if (outcome.kind === "loaded") garden = outcome.garden;
    else {
      garden = seedGarden(garden.locale);
      if (outcome.kind === "reset") notice = outcome.notice;
      persist(garden);
    }
  };
  const notify = () => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch {
      }
    }
  };
  const isValid2 = (g) => demoGardenSchema.safeParse(g).success;
  const commit = (next) => {
    garden = next;
    persist(next);
    notify();
  };
  const run = (fn) => {
    try {
      refresh();
      const out = fn(todayNow());
      if (!out.ok) return out;
      const { garden: next, ...rest } = out;
      if (next) {
        if (!isValid2(next)) return fail("internal", "the change would produce an invalid garden");
        commit(next);
      }
      return { ok: true, ...rest };
    } catch (error2) {
      return fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
    }
  };
  const snapshot = () => toSnapshot(garden);
  const currentPlanVersion = (ctx) => planVersionFor({
    today: todayNow(),
    scope: ctx.scope,
    springOffsetDays: ctx.springOffsetDays,
    garden: snapshot(),
    rules: ctx.rules
  });
  return {
    getState() {
      refresh();
      const today = safeToday();
      return { today, garden: structuredClone(garden), notice, persistent };
    },
    /** `GardenSnapshot` for `buildCarePlan`. */
    getSnapshot() {
      refresh();
      return structuredClone(snapshot());
    },
    addPlant(input) {
      return run((today) => addPlant(garden, today, input));
    },
    createTasks(inputs) {
      return run(() => createTasks(garden, inputs));
    },
    completeTask(taskId) {
      return run((today) => completeTask(garden, today, taskId));
    },
    rescheduleTask(taskId, dueDate) {
      return run(() => rescheduleTask(garden, taskId, dueDate));
    },
    removeTasks(input) {
      return run(() => removeTasks(garden, input));
    },
    /** Restores the seed exactly (dates re-based on today). Keeps the locale unless given. */
    reset(opts) {
      try {
        refresh();
        const locale = opts?.locale ?? garden.locale;
        if (locale !== "en" && locale !== "lt") return fail("invalid-input", "unknown locale");
        notice = storage ? null : "storage-unavailable";
        const today = todayNow();
        commit(materialiseSeed(options.seed, today, locale));
        return { ok: true };
      } catch (error2) {
        return fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
      }
    },
    /**
     * Switches the language of text produced from now on (plans, previews). Existing tasks
     * and bed names keep the language they were written in.
     */
    setLocale(locale) {
      try {
        refresh();
        if (locale !== "en" && locale !== "lt") return fail("invalid-input", "unknown locale");
        if (garden.locale !== locale) commit({ ...garden, locale });
        return { ok: true };
      } catch (error2) {
        return fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
      }
    },
    dismissNotice() {
      if (notice !== null) {
        notice = null;
        notify();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `buildCarePlan` over the current state; same inputs as `currentPlanVersion`. */
    plan(ctx) {
      try {
        refresh();
        return {
          ok: true,
          plan: buildCarePlan({
            garden: snapshot(),
            rules: ctx.rules,
            today: todayNow(),
            scope: ctx.scope,
            springOffsetDays: ctx.springOffsetDays,
            resolveVariety: ctx.resolveVariety
          })
        };
      } catch (error2) {
        if (error2 instanceof ZodError) {
          return fail("invalid-input", error2.issues[0]?.message ?? "invalid plan input");
        }
        return fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
      }
    },
    currentPlanVersion(ctx) {
      try {
        refresh();
        return { ok: true, planVersion: currentPlanVersion(ctx) };
      } catch (error2) {
        return error2 instanceof ZodError ? fail("invalid-input", error2.issues[0]?.message ?? "invalid plan input") : fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
      }
    },
    /**
     * Creates the proposed tasks, all or nothing.
     *
     * Order of checks (each failure leaves the state untouched):
     * 1. shape: `proposed` must pass `proposedTaskSchema`, `planVersion` its format;
     * 2. idempotency: if EVERY proposal id already exists on a task, succeed with
     *    `created: []` (a retry after an unknown outcome is safe, even though the
     *    version moved on when the first apply landed);
     * 3. staleness: `planVersion` must equal `currentPlanVersion(ctx)`, else
     *    `stale-plan` (re-plan and ask again);
     * 4. references: plants/beds must exist; then one atomic commit. Proposals
     *    already present are skipped, never duplicated.
     */
    applyPlan(proposed, planVersion, ctx) {
      try {
        refresh();
        const list = proposedListSchema.safeParse(proposed);
        if (!list.success) {
          return fail("invalid-input", `proposed: ${list.error.issues[0]?.message ?? "invalid"}`);
        }
        const version2 = planVersionSchema.safeParse(planVersion);
        if (!version2.success) return fail("invalid-input", "planVersion is malformed");
        const scope = planScopeSchema.safeParse(ctx.scope ?? {});
        if (!scope.success) return fail("invalid-input", "scope is invalid");
        const locale = ctx.locale ?? garden.locale;
        const existing = new Set(garden.tasks.flatMap((t) => t.proposalId ? [t.proposalId] : []));
        const unique = [...new Map(list.data.map((p) => [p.proposalId, p])).values()];
        const fresh = unique.filter((p) => !existing.has(p.proposalId));
        const alreadyApplied = unique.filter((p) => existing.has(p.proposalId)).map((p) => p.proposalId);
        if (fresh.length === 0) return { ok: true, created: [], alreadyApplied };
        if (currentPlanVersion(ctx) !== version2.data) {
          return fail("stale-plan", "the garden or plan inputs changed since this plan was built");
        }
        const out = createTasks(garden, proposalsToInputs(fresh, locale));
        if (!out.ok) return out;
        if (!isValid2(out.garden)) {
          return fail("internal", "the change would produce an invalid garden");
        }
        commit(out.garden);
        return { ok: true, created: out.created, alreadyApplied };
      } catch (error2) {
        if (error2 instanceof ZodError) {
          return fail("invalid-input", error2.issues[0]?.message ?? "invalid input");
        }
        return fail("internal", error2 instanceof Error ? error2.message : "unexpected error");
      }
    }
  };
}

// data/demo-garden.json
var demo_garden_default = {
  schemaVersion: 1,
  location: { name: "Vilnius", region: "LT-central" },
  beds: [
    {
      id: "bed-orchard",
      name: { en: "Orchard row", lt: "Sodo eil\u0117" },
      sun: "full",
      soil: "loam",
      x: 0,
      y: 0,
      w: 12,
      h: 3
    },
    {
      id: "bed-berries",
      name: { en: "Berry patch", lt: "Uogynas" },
      sun: "full",
      soil: "sandy",
      x: 0,
      y: 4,
      w: 8,
      h: 4
    },
    {
      id: "bed-veg-a",
      name: { en: "Vegetable bed A", lt: "Dar\u017Eo lysv\u0117 A" },
      sun: "full",
      soil: "loam",
      x: 9,
      y: 4,
      w: 4,
      h: 4
    },
    {
      id: "bed-veg-b",
      name: { en: "Vegetable bed B", lt: "Dar\u017Eo lysv\u0117 B" },
      sun: "partial",
      soil: "loam",
      x: 14,
      y: 4,
      w: 4,
      h: 4
    },
    {
      id: "bed-greenhouse",
      name: { en: "Greenhouse", lt: "\u0160iltnamis" },
      sun: "full",
      soil: "loam",
      x: 14,
      y: 0,
      w: 4,
      h: 3
    }
  ],
  plants: [
    {
      id: "plant-apple-melba",
      species: "apple",
      variety: "Melba",
      ageYears: 8,
      bedId: "bed-orchard"
    },
    {
      id: "plant-apple-auksis",
      species: "apple",
      variety: "Auksis",
      ageYears: 6,
      bedId: "bed-orchard"
    },
    {
      id: "plant-apple-lobo",
      species: "apple",
      variety: "Lobo",
      ageYears: 3,
      bedId: "bed-orchard"
    },
    {
      id: "plant-pear-conference",
      species: "pear",
      variety: "Conference",
      ageYears: 5,
      bedId: "bed-orchard"
    },
    {
      id: "plant-plum",
      species: "plum",
      variety: "Ontario",
      ageYears: 7,
      bedId: "bed-orchard"
    },
    {
      id: "plant-cherry",
      species: "cherry",
      variety: "Vladimirskaja",
      ageYears: 9,
      bedId: "bed-orchard"
    },
    {
      id: "plant-red-currant",
      species: "red-currant",
      variety: "Jonkheer van Tets",
      ageYears: 4,
      bedId: "bed-berries",
      quantity: 2
    },
    {
      id: "plant-black-currant",
      species: "black-currant",
      variety: "Ben Lomond",
      ageYears: 4,
      bedId: "bed-berries",
      quantity: 2
    },
    {
      id: "plant-gooseberry",
      species: "gooseberry",
      variety: "Hinnonmaki Red",
      ageYears: 5,
      bedId: "bed-berries"
    },
    {
      id: "plant-raspberry",
      species: "raspberry",
      variety: "Polka",
      ageYears: 2,
      bedId: "bed-berries",
      quantity: 6
    },
    {
      id: "plant-strawberry",
      species: "strawberry",
      variety: "Honeoye",
      ageYears: 1,
      bedId: "bed-veg-b",
      quantity: 12
    },
    {
      id: "plant-tomato",
      species: "tomato",
      variety: "Dru\u010Diai",
      ageYears: 0,
      bedId: "bed-greenhouse",
      quantity: 6
    },
    {
      id: "plant-cucumber",
      species: "cucumber",
      variety: "Delikatess",
      ageYears: 0,
      bedId: "bed-greenhouse",
      quantity: 4
    },
    {
      id: "plant-potato",
      species: "potato",
      variety: "Goda",
      ageYears: 0,
      bedId: "bed-veg-a",
      quantity: 20
    }
  ],
  tasks: [
    {
      id: "seed-prune-melba",
      title: { en: "Prune the Melba apple", lt: "Apkarpyti Melba obel\u012F" },
      notes: { en: "Thin crossing branches.", lt: "I\u0161retinti susikertan\u010Dias \u0161akas." },
      type: "pruning",
      dueOffsetDays: -21,
      status: "done",
      plantId: "plant-apple-melba"
    },
    {
      id: "seed-weed-berries",
      title: { en: "Weed the berry patch", lt: "I\u0161rav\u0117ti uogyn\u0105" },
      type: "weeding",
      dueOffsetDays: -9,
      status: "done",
      bedId: "bed-berries"
    },
    {
      id: "seed-water-tomato",
      title: { en: "Water the tomatoes", lt: "Palaistyti pomidorus" },
      type: "watering",
      dueOffsetDays: -3,
      status: "open",
      plantId: "plant-tomato"
    },
    {
      id: "seed-feed-raspberry",
      title: { en: "Feed the raspberries", lt: "Patr\u0119\u0161ti avietes" },
      type: "fertilizing",
      dueOffsetDays: -6,
      status: "open",
      plantId: "plant-raspberry"
    },
    {
      id: "seed-water-cucumber",
      title: { en: "Water the cucumbers", lt: "Palaistyti agurkus" },
      type: "watering",
      dueOffsetDays: 2,
      status: "open",
      plantId: "plant-cucumber",
      recurrence: { freq: "weekly", interval: 1 },
      recurrenceEndsOffsetDays: 120,
      seriesId: "series-water-cucumber"
    },
    {
      id: "seed-check-orchard",
      title: { en: "Inspect the orchard for pests", lt: "Ap\u017Ei\u016Br\u0117ti sod\u0105 d\u0117l kenk\u0117j\u0173" },
      type: "other",
      dueOffsetDays: 14,
      status: "open",
      bedId: "bed-orchard",
      recurrence: { freq: "monthly", interval: 12 },
      seriesId: "series-check-orchard"
    },
    {
      id: "seed-harvest-potato",
      title: { en: "Dig the potatoes", lt: "I\u0161kasti bulves" },
      type: "harvest",
      dueOffsetDays: 30,
      status: "open",
      plantId: "plant-potato"
    },
    {
      id: "seed-plant-strawberry",
      title: { en: "Replant strawberry runners", lt: "Persodinti bra\u0161ki\u0173 \u016Bselius" },
      type: "planting",
      dueOffsetDays: 5,
      status: "open",
      plantId: "plant-strawberry"
    }
  ]
};

// data/varieties.json
var varieties_default = {
  schemaVersion: 1,
  varieties: [
    {
      name: "Poema",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Alemanda",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Melba",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Avenarijus",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Abrikosinis",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Baltasis alyvinis",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Close",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Geltonasis arkadas",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Konfetnoje",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Korobovka",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Persikinis",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Pilkasis alyvinis",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Popierinis",
      species: "apple",
      group: "summer",
      aliases: []
    },
    {
      name: "Suislepp",
      species: "apple",
      group: "summer",
      aliases: ["Avietinis"]
    },
    {
      name: "Bosanova",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Auksis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Ber\u017Einink\u0173 ananasas",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Ber\u017Einink\u0173 avietinis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Delikates",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Keistutis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Milton",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Orlovskoje polosatoje",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Paprastasis antaninis",
      species: "apple",
      group: "autumn",
      aliases: ["Antonovka", "Antonovka obyknovennaja", "Antaninis"]
    },
    {
      name: "Prima",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Rudeninis dry\u017Euotasis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Rudenis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Sierinka",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Zorenka",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "\u017Demai\u010Di\u0173 grietininis",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "\u017Diguliovskoje",
      species: "apple",
      group: "autumn",
      aliases: []
    },
    {
      name: "Lauda",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Aldas",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Antej",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Baltarusijos sinapas",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Bogatyr",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Cortland",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Fameuse",
      species: "apple",
      group: "winter",
      aliases: ["Snieginis"]
    },
    {
      name: "Kaunis",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Kulikovskoje",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Landsberger Renette",
      species: "apple",
      group: "winter",
      aliases: ["Landsbergo renetas"]
    },
    {
      name: "Lietuvos pepinas",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Lobo",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "McIntosh",
      species: "apple",
      group: "winter",
      aliases: ["Mekinto\u0161as"]
    },
    {
      name: "Melrose",
      species: "apple",
      group: "winter",
      aliases: ["Melrouz"]
    },
    {
      name: "Moskovskoje zimneje",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Noris",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Puikis",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Reinette Coulon",
      species: "apple",
      group: "winter",
      aliases: ["Kulono renetas"]
    },
    {
      name: "Rubin",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Sinap orlovskij",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Skaistis",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Spartan",
      species: "apple",
      group: "winter",
      aliases: ["Sparten"]
    },
    {
      name: "\u0160afraninis pepinas",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "\u0160taris",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Transparente de Cronsels",
      species: "apple",
      group: "winter",
      aliases: ["Kronselinis"]
    },
    {
      name: "Vytenis",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Wealthy",
      species: "apple",
      group: "winter",
      aliases: ["Uelsi"]
    },
    {
      name: "Zviozdo\u010Dka",
      species: "apple",
      group: "winter",
      aliases: []
    },
    {
      name: "Alka",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Alva",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "J\u016Brat\u0117",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Kliapo m\u0117gstamoji",
      species: "pear",
      group: "summer",
      aliases: ["Clapp's Favourite"]
    },
    {
      name: "Kr\u0117va",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Mlijevskaja ranniaja",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Nova",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Vanden\u0117",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Vasarin\u0117 sviestin\u0117",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Lyv\u0173 ber\u0117",
      species: "pear",
      group: "summer",
      aliases: []
    },
    {
      name: "Alsa",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Alnora",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Aluona",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Alvita",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Conference",
      species: "pear",
      group: "autumn",
      aliases: ["Konferencin\u0117", "Konferencija"]
    },
    {
      name: "Gaisra",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Liepona",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Lukna",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Mramornaja",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Patten",
      species: "pear",
      group: "autumn",
      aliases: []
    },
    {
      name: "Canby",
      species: "raspberry",
      group: "summer",
      aliases: []
    },
    {
      name: "Benefis",
      species: "raspberry",
      group: "summer",
      aliases: []
    },
    {
      name: "Glen Ample",
      species: "raspberry",
      group: "summer",
      aliases: []
    },
    {
      name: "Norna",
      species: "raspberry",
      group: "summer",
      aliases: []
    },
    {
      name: "Pokusa",
      species: "raspberry",
      group: "autumn",
      aliases: []
    },
    {
      name: "Polana",
      species: "raspberry",
      group: "autumn",
      aliases: []
    },
    {
      name: "Polesie",
      species: "raspberry",
      group: "autumn",
      aliases: []
    },
    {
      name: "Polka",
      species: "raspberry",
      group: "autumn",
      aliases: []
    },
    {
      name: "Honeoye",
      species: "strawberry",
      group: "june-bearing",
      aliases: []
    },
    {
      name: "Elkat",
      species: "strawberry",
      group: "june-bearing",
      aliases: []
    },
    {
      name: "Elsanta",
      species: "strawberry",
      group: "june-bearing",
      aliases: []
    },
    {
      name: "Polka",
      species: "strawberry",
      group: "june-bearing",
      aliases: []
    },
    {
      name: "Favori",
      species: "strawberry",
      group: "everbearing",
      aliases: []
    },
    {
      name: "Murano",
      species: "strawberry",
      group: "everbearing",
      aliases: []
    },
    {
      name: "Slapukai BS",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Viltis",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Jurgiai",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Bal\u010Diai",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Au\u0161riai",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Vyt\u0117n\u0173 didieji",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Ry\u010Diai",
      species: "tomato",
      group: "determinate",
      aliases: []
    },
    {
      name: "Dru\u010Diai",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "Rutuliai",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "Skariai",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "Mil\u017Einai",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "Arvaisa",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "Sveikutis BS",
      species: "tomato",
      group: "indeterminate",
      aliases: []
    },
    {
      name: "VB Venta",
      species: "potato",
      group: "early",
      aliases: []
    },
    {
      name: "Carlita",
      species: "potato",
      group: "early",
      aliases: []
    },
    {
      name: "Goda",
      species: "potato",
      group: "early",
      aliases: []
    },
    {
      name: "Lady Claire",
      species: "potato",
      group: "early",
      aliases: []
    },
    {
      name: "Rodeo",
      species: "potato",
      group: "maincrop",
      aliases: []
    },
    {
      name: "VB Aista",
      species: "potato",
      group: "maincrop",
      aliases: []
    }
  ]
};

// data/care-rules/apple.json
var apple_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "apple",
  names: {
    en: "Apple",
    lt: "Obelis"
  },
  latin: "Malus domestica",
  catalogName: "Obelis",
  varietyGroups: [
    {
      id: "summer",
      label: {
        en: "Summer varieties",
        lt: "Vasarin\u0117s veisl\u0117s"
      }
    },
    {
      id: "autumn",
      label: {
        en: "Autumn varieties",
        lt: "Rudenin\u0117s veisl\u0117s"
      }
    },
    {
      id: "winter",
      label: {
        en: "Winter varieties",
        lt: "\u017Diemin\u0117s veisl\u0117s"
      }
    }
  ],
  rules: [
    {
      id: "apple.prune.dormant",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 4
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-01",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Prune apple tree while dormant",
        lt: "Gen\u0117ti obel\u012F ramyb\u0117s metu"
      },
      reason: {
        en: "No apple-specific Lithuanian dates were found. The Lithuanian horticulture institute (LAMMC) pear guidance for pome fruit gives late winter, once hard frosts have passed, until the start of growth; the narrower window is used. RHS (UK) also prunes free-standing apple trees in winter.",
        lt: "Obelims skirt\u0173 Lietuvos dat\u0173 nerasta. Lietuvos sodininkyst\u0117s institutas (LAMMC) kriau\u0161\u0117ms, kaip s\u0117klavaisiams, nurodo gen\u0117ti nuo \u017Eiemos pabaigos, pra\u0117jus stipriems \u0161al\u010Diams, iki vegetacijos prad\u017Eios; taikomas siauresnis langas. RHS (JK) laisvai augan\u010Dias obelis taip pat si\u016Blo gen\u0117ti \u017Eiem\u0105."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.prune.formative",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Formative pruning of young apple tree",
        lt: "Jaunos obels formavimo gen\u0117jimas"
      },
      reason: {
        en: "Timing is inferred from LAMMC pear guidance for pome fruit (no apple-specific source): newly planted trees are pruned lightly in spring, before growth starts. Window kept narrow. Shaping goal: one leader and a few well-spaced first-tier branches.",
        lt: "Laikas paimtas i\u0161 LAMMC kriau\u0161i\u0173 rekomendacij\u0173 s\u0117klavaisiams (obelims skirto \u0161altinio n\u0117ra): naujai pasodinti medeliai lengvai genimi pavasar\u012F, prie\u0161 prasidedant augimui. Langas siauras. Tikslas: vienas centrinis kamienas ir kelios tolygiai i\u0161sid\u0117s\u010Diusios pirmojo auk\u0161to \u0161akos."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.prune.summer",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 4
        },
        regions: ["LT-central"]
      },
      window: {
        from: "08-01",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Light summer pruning of apple tree",
        lt: "Lengvas vasaros gen\u0117jimas obelims"
      },
      reason: {
        en: "August summer pruning removes water sprouts and excess shoots to improve light and air for dessert varieties. It is not meant for processing fruit; keep it light.",
        lt: "Rugpj\u016B\u010Dio gen\u0117jimu pa\u0161alinami vilk\u016Bgliai ir per tank\u016Bs \u016Bgliai, kad vaisiams patekt\u0173 daugiau \u0161viesos ir oro. Tai skirta desertin\u0117ms veisl\u0117ms; gen\u0117kite saikingai."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Obelys. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2025/10/ikok_2019_obelys.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.fertilize.young",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 2
        },
        regions: ["LT-central"]
      },
      window: {
        from: "04-10",
        to: "05-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Nitrogen feed for young apple tree",
        lt: "Jaunos obels tr\u0119\u0161imas azotu"
      },
      reason: {
        en: "In the first years only nitrogen is applied, once buds start to open (or about a month after spring planting). Follow the fertilizer label for the amount.",
        lt: "Pirmaisiais metais tr\u0119\u0161iama tik azotu, kai pradeda skleistis pumpurai (arba pra\u0117jus ma\u017Edaug m\u0117nesiui po pavasarinio sodinimo). Kiekio ie\u0161kokite tr\u0105\u0161\u0173 etiket\u0117je."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Obelys. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2025/10/ikok_2019_obelys.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.fertilize.spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring feed for apple tree if needed",
        lt: "Pavasarinis obels tr\u0119\u0161imas, jei reikia"
      },
      reason: {
        en: "RHS (UK): mulched trees usually need no extra feed; a general fertilizer in early spring is only for poor harvests or visible deficiency.",
        lt: "RHS (JK): mul\u010Diuotoms obelims papildom\u0173 tr\u0105\u0161\u0173 paprastai nereikia; bendr\u0105sias tr\u0105\u0161as ankstyv\u0105 pavasar\u012F naudokite tik esant prastam derliui ar matomam tr\u016Bkumui."
      },
      springShiftable: true,
      source: {
        title: "RHS: How to grow apples",
        url: "https://www.rhs.org.uk/fruit/apples/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.spray.pre-bud-swell",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-12"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Preventive spray before bud swell",
        lt: "Prevencinis pur\u0161kimas prie\u0161 pumpur\u0173 brinkim\u0105"
      },
      reason: {
        en: "Before buds swell, a preventive treatment targets overwintering mites and bark diseases. Calendar dates are approximate for central Lithuania; the stage (dormant buds) decides. Timing and purpose only; the engine adds the label notice.",
        lt: "Prie\u0161 pumpur\u0173 brinkim\u0105 atliekamas prevencinis apdorojimas nuo per\u017Eiemojan\u010Di\u0173 erki\u0173 ir \u017Eiev\u0117s lig\u0173. Datos apytiksl\u0117s vidurio Lietuvai; lemia tarpsnis (u\u017Emig\u0119 pumpurai). Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Obelys. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2025/10/ikok_2019_obelys.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "apple.spray.post-bloom",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-20",
        to: "06-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Post-bloom protection against scab and aphids",
        lt: "Apsauga po \u017Eyd\u0117jimo nuo raupli\u0173 ir amar\u0173"
      },
      reason: {
        en: "After petal fall the guidelines place protection against scab and aphids, decided by monitoring. Calendar dates are approximate; check the stage and treat only if monitoring shows need. Timing and purpose only; the engine adds the label notice.",
        lt: "Krintant vainiklapiams gair\u0117s numato apsaug\u0105 nuo raupli\u0173 ir amar\u0173, remiantis steb\u0117sena. Datos apytiksl\u0117s; tikrinkite tarpsn\u012F ir apdorokite tik kai steb\u0117sena rodo poreik\u012F. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Obelys. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2025/10/ikok_2019_obelys.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "apple.water.young",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "09-01"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water young apple trees in dry weather",
        lt: "Laistyti jaunus medelius sausros metu (obelis)"
      },
      reason: {
        en: "RHS (UK): newly planted trees need watering during dry spells in their first years; once established they rarely do. Water only when the weather is dry.",
        lt: "RHS (JK): naujai pasodintus medelius reikia laistyti sausros metu pirmaisiais metais; \u012Fsitvirtin\u0119 jie retai reikalauja laistymo. Laistykite tik sausu oru."
      },
      springShiftable: false,
      source: {
        title: "RHS: How to grow apples",
        url: "https://www.rhs.org.uk/fruit/apples/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.harvest.summer",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["summer"],
        regions: ["LT-central"]
      },
      window: {
        from: "08-21",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick summer apples",
        lt: "Skinti vasarines obuoli\u0173 veisles"
      },
      reason: {
        en: "Institute cultivar sheets (LAMMC) list the summer cultivars Poema and Alemanda for the last third of August. The Lithuanian Encyclopedia (VLE) gives late July to late August for summer apples; the narrower institute window is used.",
        lt: "Instituto (LAMMC) veisli\u0173 lapuose vasarin\u0117s veisl\u0117s Poema ir Alemanda nurodomos skinti rugpj\u016B\u010Dio tre\u010Di\u0105j\u012F de\u0161imtadien\u012F. Lietuvi\u0173 enciklopedija (VLE) vasarin\u0117ms obelims nurodo nuo liepos pabaigos iki rugpj\u016B\u010Dio pabaigos; taikomas siauresnis instituto langas."
      },
      springShiftable: false,
      source: {
        title: "LAMMC Sodininkyst\u0117s ir dar\u017Eininkyst\u0117s institutas: Sodo augal\u0173 veisl\u0117s 2024",
        url: "https://www.lammc.lt/data/public/uploads/2024/04/2024_sdi_veisles.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.harvest.autumn",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["autumn"],
        regions: ["LT-central"]
      },
      window: {
        from: "09-20",
        to: "10-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick autumn apples",
        lt: "Skinti rudenines obuoli\u0173 veisles"
      },
      reason: {
        en: "The institute (LAMMC) lists the autumn cultivar Bosanova for the first decade of October. The Lithuanian Encyclopedia (VLE) says autumn apples ripen in September; the overlap is used. Check your cultivar.",
        lt: "Institutas (LAMMC) rudenin\u0119 veisl\u0119 Bosanova nurodo skinti spalio pirm\u0105j\u012F de\u0161imtadien\u012F. Lietuvi\u0173 enciklopedija (VLE) teigia, kad rudeniniai obuoliai noksta rugs\u0117j\u012F; taikomas sutampantis langas. Tikslinkite pagal savo veisl\u0119."
      },
      springShiftable: false,
      source: {
        title: "LAMMC Sodininkyst\u0117s ir dar\u017Eininkyst\u0117s institutas: Sodo augal\u0173 veisl\u0117s 2024",
        url: "https://www.lammc.lt/data/public/uploads/2024/04/2024_sdi_veisles.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "apple.harvest.winter",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["winter"],
        regions: ["LT-central"]
      },
      window: {
        from: "10-05",
        to: "10-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick winter apples",
        lt: "Skinti \u017Eiemines obuoli\u0173 veisles"
      },
      reason: {
        en: "The institute (LAMMC) lists the winter cultivar Lauda for the second decade of October. Based on one cultivar, so check the variety. The Lithuanian Encyclopedia (VLE) adds that winter apples ripen in storage and keep for months.",
        lt: "Institutas (LAMMC) \u017Eiemin\u0119 veisl\u0119 Lauda nurodo skinti spalio antr\u0105j\u012F de\u0161imtadien\u012F. Remiantis viena veisle, tikslinkite pagal veisl\u0119. Lietuvi\u0173 enciklopedija (VLE) priduria, kad \u017Eieminiai obuoliai nunoksta saugykloje ir laikosi m\u0117nesius."
      },
      springShiftable: false,
      source: {
        title: "LAMMC Sodininkyst\u0117s ir dar\u017Eininkyst\u0117s institutas: Sodo augal\u0173 veisl\u0117s 2024",
        url: "https://www.lammc.lt/data/public/uploads/2024/04/2024_sdi_veisles.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/black-currant.json
var black_currant_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "black-currant",
  names: {
    en: "Black currant",
    lt: "Juodieji serbentai"
  },
  latin: "Ribes nigrum",
  catalogName: "Juodieji serbentai",
  varietyGroups: [],
  rules: [
    {
      id: "black-currant.prune.formative",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-20",
        to: "04-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Cut newly planted bushes hard",
        lt: "Pasodint\u0173 kr\u016Bm\u0173 stiprus patrumpinimas"
      },
      reason: {
        en: "RHS (UK): after planting cut all stems to one or two buds above ground; no fruit forms in year one, and in years two and three prune lightly (more if growth is weak). The RHS gives no month; the window is the first dormant spring and is an approximate, conservative Vilnius estimate.",
        lt: "RHS (JK): pasodinus visus \u016Bglius patrumpinkite iki vieno ar dviej\u0173 pumpur\u0173 vir\u0161 \u017Eem\u0117s; pirmais metais uog\u0173 nebus, antraisiais ir tre\u010Diaisiais gen\u0117kite saikingai (daugiau, jei augimas silpnas). RHS m\u0117nesio nenurodo; langas yra pirmas ramyb\u0117s pavasaris, apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow blackcurrants",
        url: "https://www.rhs.org.uk/fruit/blackcurrants",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "black-currant.prune.renewal",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Renew black currant bush: remove oldest stems",
        lt: "Juod\u0173j\u0173 serbent\u0173 kr\u016Bmo atjauninimas: seniausi\u0173 \u016Bgli\u0173 \u0161alinimas"
      },
      reason: {
        en: "RHS (UK): prune every winter, cutting out up to a third of the oldest, darker and thicker stems to the base; the shoots that replace them fruit well for several years. The RHS gives no month, and winter guidance varies between regions, so this uses the narrower dormant window before bud break, an approximate Vilnius estimate.",
        lt: "RHS (JK): gen\u0117kite kiekvien\u0105 \u017Eiem\u0105, iki pagrindo i\u0161pjaudami iki tre\u010Ddalio seniausi\u0173, tamsesni\u0173 ir storesni\u0173 stieb\u0173; juos pakeit\u0119 \u016Bgliai gerai dera kelet\u0105 met\u0173. RHS m\u0117nesio nenurodo, o \u017Eiemos patarimai \u012Fvairiuose regionuose skiriasi, tod\u0117l naudojamas siauresnis ramyb\u0117s langas prie\u0161 pumpur\u0173 skleidim\u0105si, apytikslis Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow blackcurrants",
        url: "https://www.rhs.org.uk/fruit/blackcurrants",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "black-currant.inspect.big-bud",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "02-20",
        to: "03-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Check for swollen buds (big bud mite)",
        lt: "Patikrinkite, ar n\u0117ra patinusi\u0173 pumpur\u0173 (pumpurin\u0117 erkut\u0117)"
      },
      reason: {
        en: "RHS (UK): affected buds are swollen and rounded and most easily seen in late winter; on lightly affected plants pick them off in winter and dispose of them away from blackcurrants. Window is an approximate Vilnius estimate for late winter.",
        lt: "RHS (JK): pa\u017Eeisti pumpurai yra patin\u0119 ir apval\u016Bs, geriausiai matomi \u017Eiemos pabaigoje; silpnai pa\u017Eeistuose augaluose juos nuskinkite \u017Eiem\u0105 ir i\u0161meskite toliau nuo juod\u0173j\u0173 serbent\u0173. Langas yra apytikslis \u017Eiemos pabaigos Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Blackcurrant big bud mite",
        url: "https://www.rhs.org.uk/biodiversity/blackcurrant-big-bud-mite",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "black-currant.fertilize.early-spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring mulch, and feed only if crops are poor",
        lt: "Pavasar\u012F mul\u010Diuokite, tr\u0119\u0161kite tik jei derlius prastas"
      },
      reason: {
        en: "RHS (UK): a thick mulch is spread on ground-grown bushes, leaving a small ring clear of the stems; regularly mulched bushes usually need no extra feed, and if harvests are poor a granular fertiliser is applied in early spring, based on a deficiency check. The RHS gives no dates; late March is a conservative Vilnius start after the thaw.",
        lt: "RHS (JK): gruntini\u0173 kr\u016Bm\u0173 aplinka storai mul\u010Diuojama, palikant aplink stiebus laisv\u0105 \u017Eied\u0105; reguliariai mul\u010Diuojami kr\u016Bmai papildomo tr\u0119\u0161imo paprastai nereikalauja, o jei derlius prastas, ankstyv\u0105 pavasar\u012F barstomos granuliuotos tr\u0105\u0161os, \u012Fvertinus tr\u016Bkumus. RHS dat\u0173 nenurodo; kovo pabaiga yra atsargi Vilniaus prad\u017Eia po atlyd\u017Eio."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow blackcurrants",
        url: "https://www.rhs.org.uk/fruit/blackcurrants",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "black-currant.water.young-bushes",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-01",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Water young bushes in dry spells",
        lt: "Sausros metu laistykite jaunus kr\u016Bmus"
      },
      reason: {
        en: "RHS (UK): water new plants regularly in dry spells during their first two years; established ground-grown bushes need no routine watering, and heavy watering as fruit ripens can split the skins. The RHS gives no months; the summer window is a conservative estimate.",
        lt: "RHS (JK): naujus augalus pirmus dvejus metus sausros metu laistykite reguliariai; \u012Fsitvirtinusi\u0173 gruntini\u0173 kr\u016Bm\u0173 \u012Fprastai laistyti nereikia, o gausus laistymas uogoms br\u0119stant gali jas sutr\u016Bkdyti. RHS m\u0117nesi\u0173 nenurodo; vasaros langas yra atsargus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow blackcurrants",
        url: "https://www.rhs.org.uk/fruit/blackcurrants",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "black-currant.harvest.main",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-05",
        to: "07-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick black currants",
        lt: "Juod\u0173j\u0173 serbent\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): black currants ripen from midsummer onwards depending on variety, and bushes should be netted before fruit starts to ripen. The RHS gives no months; this narrow window is a conservative Vilnius estimate and later varieties may ripen after it.",
        lt: "RHS (JK): juodieji serbentai noksta nuo vasaros vidurio, priklausomai nuo veisl\u0117s, o kr\u016Bmus reikia u\u017Edengti tinklu prie\u0161 uogoms pradedant nokti. RHS m\u0117nesi\u0173 nenurodo; \u0161is siauras langas yra atsargus Vilniaus \u012Fvertis, v\u0117lesn\u0117s veisl\u0117s gali sunokti v\u0117liau."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): Blackcurrants, grow your own",
        url: "https://www.rhs.org.uk/fruit/blackcurrants/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/carrot.json
var carrot_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "carrot",
  names: {
    en: "Carrot",
    lt: "Morka"
  },
  latin: "Daucus carota subsp. sativus",
  catalogName: "Morkos",
  varietyGroups: [],
  rules: [
    {
      id: "carrot.sow",
      taskType: "sowing",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "04-25",
        to: "06-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Sow carrots outdoors",
        lt: "Mork\u0173 s\u0117ja \u012F lauk\u0105"
      },
      reason: {
        en: "RHS (UK) gives April to early July for sowing outdoors; the window here is narrower and ends in early June, matching the plant catalog seed (April-June). UK guidance, adapted for Lithuania.",
        lt: "RHS (UK) nurodo s\u0117j\u0105 lauke nuo baland\u017Eio iki liepos prad\u017Eios; \u010Dia langas siauresnis ir baigiasi bir\u017Eelio prad\u017Eioje, kaip augal\u0173 kataloge (balandis-bir\u017Eelis). Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "carrot.cover.fly",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "04-25",
        to: "06-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Cover carrots against carrot fly",
        lt: "Mork\u0173 u\u017Edengimas nuo morkin\u0117s mus\u0117s"
      },
      reason: {
        en: "Insect-proof mesh over the whole crop is the most effective carrot fly barrier (RHS (UK) research); put it on at sowing for sowings made before mid-May. Carrots sown after mid-May miss the first fly generation. Approximate window while the crop is young. UK guidance, adapted for Lithuania.",
        lt: "Vabzd\u017Eiams nepralaidus tinklelis vir\u0161 viso pas\u0117lio yra veiksmingiausia kli\u016Btis nuo morkin\u0117s mus\u0117s (RHS (UK) tyrimai); j\u012F d\u0117kite s\u0117jos metu, jei s\u0117ta iki gegu\u017E\u0117s vidurio. Po gegu\u017E\u0117s vidurio pas\u0117tos morkos i\u0161vengia pirmosios musi\u0173 kartos. Langas apytikslis, kol pas\u0117lis jaunas. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "carrot.thin",
      taskType: "weeding",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "05-25",
        to: "07-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Thin carrot seedlings",
        lt: "Mork\u0173 retinimas"
      },
      reason: {
        en: "Thin seedlings to at least about 5 cm apart; overcrowding distorts roots (RHS (UK)). Approximate window a few weeks after sowing. UK guidance, adapted for Lithuania.",
        lt: "Daigus retinkite bent ma\u017Edaug 5 cm atstumu; per tank\u016Bs augalai deformuoja \u0161akniavaisius (RHS (UK)). Langas apytikslis: kelios savait\u0117s po s\u0117jos. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "carrot.water.dry-spell",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-15",
        to: "08-31"
      },
      recurrence: {
        freq: "weekly",
        interval: 2
      },
      title: {
        en: "Water carrots in long dry spells",
        lt: "Mork\u0173 laistymas ilg\u0173 sausr\u0173 metu"
      },
      reason: {
        en: "Carrots in the ground rarely need watering, but a good soak in long dry spells avoids roots splitting when moisture varies a lot (RHS (UK)). Reminder every other week. UK guidance, adapted for Lithuania.",
        lt: "\u017Dem\u0117je augan\u010Dioms morkoms laistymo retai reikia, ta\u010Diau gausiai palaistyti ilg\u0173 sausr\u0173 metu verta, kad \u0161akniavaisiai neskilin\u0117t\u0173 d\u0117l dideli\u0173 dr\u0117gm\u0117s svyravim\u0173 (RHS (UK)). Priminimas kas antr\u0105 savait\u0119. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "carrot.harvest",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "08-01",
        to: "10-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Harvest carrots",
        lt: "Mork\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "Carrots are ready about 12-16 weeks after sowing; harvest when large enough to use (RHS (UK)). Sown late April to early June, they are ready from late July; the window starts in August and ends before hard frost, narrower than the plant catalog seed (July-October). UK guidance, adapted for Lithuania.",
        lt: "Morkos b\u016Bna paruo\u0161tos po ma\u017Edaug 12-16 savai\u010Di\u0173 nuo s\u0117jos; skinkite, kai pakankamai didel\u0117s (RHS (UK)). Pas\u0117tos baland\u017Eio pabaigoje - bir\u017Eelio prad\u017Eioje jos b\u016Bna paruo\u0161tos nuo liepos pabaigos; langas prasideda rugpj\u016Bt\u012F ir baigiasi iki stipri\u0173 \u0161aln\u0173, siauriau nei augal\u0173 kataloge (liepa-spalis). Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "carrot.store",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "10-20",
        to: "11-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Lift and store remaining carrots",
        lt: "Likusi\u0173 mork\u0173 i\u0161kasimas ir sand\u0117liavimas"
      },
      reason: {
        en: "In late autumn carrots can stay in the ground with the tops cut and the bed covered; if the soil becomes waterlogged, lift the rest and store them in a crate or box (RHS (UK)). Approximate window. UK guidance, adapted for Lithuania.",
        lt: "V\u0117lyv\u0105 ruden\u012F morkos gali likti \u017Eem\u0117je nupjovus lapus ir u\u017Edengus lysv\u0119; jei dirva u\u017Emirksta, likusias i\u0161kaskite ir laikykite d\u0117\u017E\u0117je (RHS (UK)). Langas apytikslis. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow carrots",
        url: "https://www.rhs.org.uk/vegetables/carrots/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/cherry.json
var cherry_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "cherry",
  names: {
    en: "Cherry",
    lt: "Vy\u0161nia"
  },
  latin: "Prunus cerasus",
  catalogName: "Vy\u0161nia",
  varietyGroups: [],
  rules: [
    {
      id: "cherry.prune.young",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "04-10",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Light formative pruning of young cherry",
        lt: "Lengvas jaunos vy\u0161nios formavimas"
      },
      reason: {
        en: "RHS (UK): light formative pruning of young cherry trees in early spring. Established trees are pruned after harvest instead, to lower silver leaf and canker risk.",
        lt: "RHS (JK): jaunas vy\u0161nias lengvai formuoti ankstyv\u0105 pavasar\u012F. Suaugusias gen\u0117kite po derliaus, kad suma\u017E\u0117t\u0173 sidabralig\u0117s ir v\u0117\u017Eio rizika."
      },
      springShiftable: true,
      source: {
        title: "RHS: How to grow cherries",
        url: "https://www.rhs.org.uk/fruit/cherries/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cherry.prune.post-harvest",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 4
        },
        regions: ["LT-central"]
      },
      window: {
        from: "07-25",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Prune cherry tree after harvest",
        lt: "Gen\u0117ti vy\u0161ni\u0105 po derliaus"
      },
      reason: {
        en: "RHS (UK): prune once a year as soon as harvest ends (usually late July or August), when silver leaf and bacterial canker risk is lower. No Baltic-climate source was found; the window is set to the Lithuanian harvest period.",
        lt: "RHS (JK): gen\u0117kite kart\u0105 per metus, kai tik baigiasi derlius (paprastai liepos pabaigoje ar rugpj\u016Bt\u012F), kai sidabralig\u0117s ir bakterinio v\u0117\u017Eio rizika ma\u017Eesn\u0117. Baltijos regiono \u0161altinio nerasta; langas pritaikytas Lietuvos derliaus laikui."
      },
      springShiftable: false,
      source: {
        title: "RHS: How to grow cherries",
        url: "https://www.rhs.org.uk/fruit/cherries/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cherry.fertilize.spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-20",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Early spring nitrogen feed for cherry",
        lt: "Ankstyvo pavasario tr\u0119\u0161imas azotu vy\u0161nioms"
      },
      reason: {
        en: "Nitrogen fertilizer is mostly applied in early spring; phosphorus and potassium in autumn if needed. Soil and leaf tests decide the need.",
        lt: "Azoto tr\u0105\u0161omis da\u017Eniausiai tr\u0119\u0161iama ankstyv\u0105 pavasar\u012F; fosforo ir kalio tr\u0105\u0161os, jei reikia, naudojamos ruden\u012F. Poreik\u012F lemia dirvo\u017Eemio ir lap\u0173 analiz\u0117."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Vy\u0161nios. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://lammc.lt/data/public/uploads/2023/02/ikok_gaires_vysnios_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cherry.spray.pre-bud-swell",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Preventive spray before bud swell",
        lt: "Prevencinis pur\u0161kimas prie\u0161 pumpur\u0173 brinkim\u0105"
      },
      reason: {
        en: "Before buds swell, a preventive treatment targets overwintering mites. Calendar dates are approximate for central Lithuania; the stage decides. Timing and purpose only; the engine adds the label notice.",
        lt: "Prie\u0161 pumpur\u0173 brinkim\u0105 atliekamas prevencinis apdorojimas nuo per\u017Eiemojan\u010Di\u0173 erki\u0173. Datos apytiksl\u0117s vidurio Lietuvai; lemia tarpsnis. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Vy\u0161nios. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://lammc.lt/data/public/uploads/2023/02/ikok_gaires_vysnios_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "cherry.spray.post-bloom",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-10",
        to: "05-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Post-bloom protection against moniliosis and leaf spot",
        lt: "Apsauga po \u017Eyd\u0117jimo nuo monilioz\u0117s ir kokomikoz\u0117s"
      },
      reason: {
        en: "After petal fall the guidelines list protection against moniliosis and cherry leaf spot (coccomycosis). Calendar dates are approximate; cold wet weather during bloom raises the risk. Timing and purpose only; the engine adds the label notice.",
        lt: "Krintant vainiklapiams gair\u0117se nurodyta apsauga nuo monilioz\u0117s ir vy\u0161ni\u0173 kokomikoz\u0117s. Datos apytiksl\u0117s; \u0161altas dr\u0117gnas oras \u017Eyd\u0117jimo metu didina rizik\u0105. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Vy\u0161nios. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://lammc.lt/data/public/uploads/2023/02/ikok_gaires_vysnios_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "cherry.water.young",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "09-01"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water young cherry trees in dry weather",
        lt: "Laistyti jaunus medelius sausros metu (vy\u0161nia)"
      },
      reason: {
        en: "RHS (UK): newly planted trees need watering during dry spells in their first years; once established they rarely do. Water only when the weather is dry.",
        lt: "RHS (JK): naujai pasodintus medelius reikia laistyti sausros metu pirmaisiais metais; \u012Fsitvirtin\u0119 jie retai reikalauja laistymo. Laistykite tik sausu oru."
      },
      springShiftable: false,
      source: {
        title: "RHS: How to grow cherries",
        url: "https://www.rhs.org.uk/fruit/cherries/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cherry.harvest.main",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-05",
        to: "08-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Harvest cherries",
        lt: "Skinti vy\u0161nias"
      },
      reason: {
        en: "Institute cultivar sheets (LAMMC) give ripening from the first decade of July (Verkn\u0117) to late July or early August (Agera).",
        lt: "Instituto (LAMMC) veisli\u0173 lapuose nurodoma, kad uogos noksta nuo liepos pirmojo de\u0161imtadienio (Verkn\u0117) iki liepos pabaigos ar rugpj\u016B\u010Dio prad\u017Eios (Agera)."
      },
      springShiftable: false,
      source: {
        title: "LAMMC Sodininkyst\u0117s ir dar\u017Eininkyst\u0117s institutas: Sodo augal\u0173 veisl\u0117s 2024",
        url: "https://www.lammc.lt/data/public/uploads/2024/04/2024_sdi_veisles.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/cucumber.json
var cucumber_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "cucumber",
  names: {
    en: "Cucumber",
    lt: "Agurkas"
  },
  latin: "Cucumis sativus",
  catalogName: "Agurkai",
  varietyGroups: [],
  rules: [
    {
      id: "cucumber.sow.indoors",
      taskType: "sowing",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "04-21",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Sow cucumber seed for seedlings",
        lt: "Agurk\u0173 s\u0117kl\u0173 s\u0117ja daigams"
      },
      reason: {
        en: "Seed for seedlings is sown in the last ten days of April; seedlings take about 25-30 days (LAMMC IKOK guide for field cucumbers). Sown singly in pots to avoid pricking out.",
        lt: "S\u0117klos daigams s\u0117jamos baland\u017Eio paskutin\u012F de\u0161imtadien\u012F; daigai auga apie 25-30 dien\u0173 (LAMMC IKOK gair\u0117s lauko agurkams). Geriausia s\u0117ti po vien\u0105 \u012F puodelius, kad nereik\u0117t\u0173 pikuoti."
      },
      springShiftable: true,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Lauko agurkai",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_lauko_agurkai.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.harden-off",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "05-25",
        to: "06-03"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Harden off cucumber seedlings",
        lt: "Agurk\u0173 daig\u0173 gr\u016Bdinimas"
      },
      reason: {
        en: "Seedlings are acclimatised to outdoor conditions gradually before planting out (RHS (UK)). Window is an approximate lead-in to planting out in early June. UK guidance, adapted for Lithuania.",
        lt: "Prie\u0161 sodinim\u0105 daigai palaipsniui pratinami prie lauko s\u0105lyg\u0173 (RHS (UK)). Langas apytiksliai yra pasiruo\u0161imas sodinimui bir\u017Eelio prad\u017Eioje. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow cucumbers",
        url: "https://www.rhs.org.uk/vegetables/cucumbers/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.plant-out",
      taskType: "planting",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-01",
        to: "06-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Plant cucumber seedlings out",
        lt: "Agurk\u0173 daig\u0173 sodinimas \u012F lauk\u0105"
      },
      reason: {
        en: "Seedlings 25-30 cm tall with 5-6 leaves are planted in early June, after spring frosts are over (LAMMC IKOK guide for field cucumbers). The plant catalog seed allows sowing from April; the later start here is for outdoor planting only.",
        lt: "25-30 cm auk\u0161\u010Dio daigai su 5-6 lapais sodinami bir\u017Eelio prad\u017Eioje, pra\u0117jus pavasario \u0161alnoms (LAMMC IKOK gair\u0117s lauko agurkams). Augal\u0173 katalogas leid\u017Eia s\u0117ti nuo baland\u017Eio; \u010Dia v\u0117lesn\u0117 prad\u017Eia skirta tik sodinimui \u012F lauk\u0105."
      },
      springShiftable: true,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Lauko agurkai",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_lauko_agurkai.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.support",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-01",
        to: "06-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Set up a cucumber trellis",
        lt: "Agurk\u0173 atramos \u012Frengimas"
      },
      reason: {
        en: "Supports are installed at planting so the tendrils have something to grip; stems are tied in at first (RHS (UK)). Window follows planting out. UK guidance, adapted for Lithuania.",
        lt: "Atramos \u012Frengiamos sodinant, kad \u016Bseliai tur\u0117t\u0173 u\u017E ko laikytis; prad\u017Eioje stiebai priri\u0161ami (RHS (UK)). Langas seka sodinimo lang\u0105. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow cucumbers",
        url: "https://www.rhs.org.uk/vegetables/cucumbers/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.pinch.tip",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-20",
        to: "07-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pinch the cucumber growing tip",
        lt: "Agurk\u0173 vir\u0161\u016Bn\u0117s prisegimas"
      },
      reason: {
        en: "Outdoor cucumbers are pinched at the tip after about seven leaves (RHS (UK)). The window is approximate, a few weeks after planting out. UK guidance, adapted for Lithuania.",
        lt: "Lauko agurk\u0173 vir\u0161\u016Bn\u0117 prisegama po ma\u017Edaug septyni\u0173 lap\u0173 (RHS (UK)). Langas apytikslis, kelios savait\u0117s po sodinimo. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow cucumbers",
        url: "https://www.rhs.org.uk/vegetables/cucumbers/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.fertilize.topup",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-05",
        to: "06-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Feed cucumbers at the 4-6 leaf stage",
        lt: "Agurk\u0173 tr\u0119\u0161imas 4-6 lapeli\u0173 tarpsniu"
      },
      reason: {
        en: "A top-up of nitrogen is given at the 4-6 leaf stage; once flowering and fruiting start, nitrogen demand falls and potassium demand rises (LAMMC IKOK guide for field cucumbers). Timing and purpose only. The window is approximate: shortly after planting out, when plants reach that leaf stage.",
        lt: "Azoto papildomas tr\u0119\u0161imas atliekamas 4-6 lapeli\u0173 tarpsniu; prasid\u0117jus \u017Eyd\u0117jimui ir der\u0117jimui azoto poreikis ma\u017E\u0117ja, o kalio did\u0117ja (LAMMC IKOK gair\u0117s lauko agurkams). Tik laikas ir paskirtis. Langas apytikslis: netrukus po sodinimo, kai augalai pasiekia \u0161\u012F lap\u0173 tarpsn\u012F."
      },
      springShiftable: true,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Lauko agurkai",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_lauko_agurkai.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.water.fruiting",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-20",
        to: "08-31"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water cucumbers generously",
        lt: "Gausus agurk\u0173 laistymas"
      },
      reason: {
        en: "Cucumbers like generous watering, especially during flowering and fruit set; water when the soil lacks moisture (LAMMC IKOK guide for field cucumbers). Approximate window from flowering to the end of August.",
        lt: "Agurkai m\u0117gsta gaus\u0173 laistym\u0105, ypa\u010D \u017Eyd\u0117jimo ir vaisi\u0173 u\u017Euomazg\u0173 formavimosi metu; laistykite, kai dirvoje tr\u016Bksta dr\u0117gm\u0117s (LAMMC IKOK gair\u0117s lauko agurkams). Langas apytikslis: nuo \u017Eyd\u0117jimo iki rugpj\u016B\u010Dio pabaigos."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Lauko agurkai",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_lauko_agurkai.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "cucumber.harvest",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "07-20",
        to: "09-15"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Pick cucumbers often",
        lt: "Da\u017Enas agurk\u0173 skynimas"
      },
      reason: {
        en: "Fruit is picked frequently, early in the day, at the size suited to the variety (LAMMC IKOK guide for field cucumbers). Some hybrids start about 48-52 days after planting, so the window starts in late July, later than the July start in the plant catalog seed, to stay conservative.",
        lt: "Vaisiai skinami da\u017Enai, anksti ryte, tinkamo dyd\u017Eio pagal veisl\u0119 (LAMMC IKOK gair\u0117s lauko agurkams). Kai kurie hibridai pradeda der\u0117ti po 48-52 dien\u0173 nuo pasodinimo, tod\u0117l langas prasideda liepos pabaigoje, v\u0117liau nei augal\u0173 kataloge, laikantis atsargumo."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Lauko agurkai",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_lauko_agurkai.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/gooseberry.json
var gooseberry_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "gooseberry",
  names: {
    en: "Gooseberry",
    lt: "Agrastas"
  },
  latin: "Ribes uva-crispa",
  catalogName: "Agrastai",
  varietyGroups: [],
  rules: [
    {
      id: "gooseberry.prune.winter",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 2
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Prune gooseberry, replace older branches",
        lt: "Agrast\u0173 gen\u0117jimas, senesni\u0173 \u0161ak\u0173 keitimas"
      },
      reason: {
        en: "RHS (UK): prune bushes in late winter to early spring while dormant, before growth appears: first remove dead or damaged shoots, then each year or every other year one to three older, less productive branches; keep the centre open. The window is the narrower dormant period, an approximate Vilnius estimate.",
        lt: "RHS (JK): gen\u0117kite kr\u016Bmus \u017Eiemos pabaigoje ar ankstyv\u0105 pavasar\u012F ramyb\u0117s metu, prie\u0161 pasirodant augimui: pirmiausia pa\u0161alinkite negyvus ar pa\u017Eeistus \u016Bglius, tada kasmet ar kas antrus metus vien\u0105 ar tris senesnes, ma\u017Eiau deran\u010Dias \u0161akas; palikite atvir\u0105 kr\u016Bmo vidur\u012F. Langas yra siauresnis ramyb\u0117s laikotarpis, apytikslis Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Pruning and training gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries/gooseberry-pruning-and-training",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.prune.formative",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Shape young gooseberry bushes",
        lt: "Jaun\u0173 agrast\u0173 kr\u016Bm\u0173 formavimas"
      },
      reason: {
        en: "RHS (UK): in year one keep up to five strong, well-spaced shoots and cut them back by half to three-quarters; in late winter of year two choose eight to ten outward main branches and shorten them by up to a quarter. Window is an approximate, conservative Vilnius estimate for the dormant period.",
        lt: "RHS (JK): pirmais metais palikite iki penki\u0173 stipri\u0173, tolygiai i\u0161sid\u0117s\u010Diusi\u0173 \u016Bgli\u0173 ir juos patrumpinkite perpus ar trimis ketvirtadaliais; antr\u0173 met\u0173 \u017Eiemos pabaigoje pasirinkite a\u0161tuonias de\u0161imt \u012F i\u0161or\u0119 augan\u010Di\u0173 pagrindini\u0173 \u0161ak\u0173 ir patrumpinkite iki ketvirtadalio. Langas yra apytikslis atsargus ramyb\u0117s laikotarpio Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Pruning and training gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries/gooseberry-pruning-and-training",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.fertilize.early-spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring mulch, feed only if soil is poor",
        lt: "Pavasar\u012F mul\u010Diuokite, tr\u0119\u0161kite tik esant skurd\u017Eiam dirvo\u017Eemiui"
      },
      reason: {
        en: "RHS (UK): mulch at least 5 cm thick, leaving a clear ring around the stems; feed in-ground bushes with a granular fertiliser in early spring only if the soil is poor or a deficiency shows, and avoid excess nitrogen, which encourages mildew-prone growth. Window is an approximate, conservative Vilnius estimate.",
        lt: "RHS (JK): mul\u010Diuokite bent 5 cm sluoksniu, palikdami laisv\u0105 \u017Eied\u0105 aplink stiebus; gruntinius kr\u016Bmus ankstyv\u0105 pavasar\u012F tr\u0119\u0161kite granuliuotomis tr\u0105\u0161omis tik jei dirvo\u017Eemis skurdus ar matyti tr\u016Bkum\u0173, o azoto pertekliaus venkite, nes jis skatina miltligei iml\u0173 augim\u0105. Langas yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.water.fruit-swell",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "06-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Water in dry spells at flowering and fruit swell",
        lt: "Sausros metu laistykite \u017Eyd\u0117jimo ir uog\u0173 augimo metu"
      },
      reason: {
        en: "RHS (UK): established in-ground gooseberries rarely need watering, but watering matters most during flowering and fruit swelling; water new plants regularly in dry spells for the first couple of years. The RHS gives no dates; the window is a conservative Vilnius estimate.",
        lt: "RHS (JK): \u012Fsitvirtin\u0119 gruntiniai agrastai retai reikalauja laistymo, ta\u010Diau laistymas svarbiausias \u017Eyd\u0117jimo ir uog\u0173 augimo metu; naujus augalus pirmus por\u0105 met\u0173 sausros metu laistykite reguliariai. RHS dat\u0173 nenurodo; langas yra atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.inspect.sawfly",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-01",
        to: "06-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Check for sawfly larvae and hand-pick them",
        lt: "Patikrinkite, ar n\u0117ra pj\u016Bkleli\u0173 lerv\u0173, ir jas surinkite rankomis"
      },
      reason: {
        en: "RHS (UK): larvae are active from late April to June in the first generation and again later in summer; check plants regularly from April and remove larvae by hand where practical. The window is approximate, covers the first generation only, and shifts with spring timing.",
        lt: "RHS (JK): pirmosios kartos lervos aktyvios nuo baland\u017Eio pabaigos iki bir\u017Eelio ir v\u0117liau v\u0117l vasar\u0105; augalus tikrinkite reguliariai nuo baland\u017Eio ir lervas rinkite rankomis, kur \u012Fmanoma. Langas apytikslis, apima tik pirm\u0105j\u0105 kart\u0105 ir kei\u010Diasi pagal pavasario laik\u0105."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Gooseberry sawfly",
        url: "https://www.rhs.org.uk/biodiversity/gooseberry-sawfly",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.harvest.thin-green",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "06-15",
        to: "06-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick every other berry green for cooking",
        lt: "Skinkite kas antr\u0105 uog\u0105 \u017Eali\u0105 virimui"
      },
      reason: {
        en: "RHS (UK): in June pick every other fruit while still green and underripe for cooking, so the rest grow larger. The window is the second half of June, a conservative Vilnius estimate; the plant catalog shows only the main July-August season.",
        lt: "RHS (JK): bir\u017Eel\u012F skinkite kas antr\u0105 uog\u0105, kol ji \u017Ealia ir nesunokusi, virimui, kad likusios u\u017Eaugt\u0173 didesn\u0117s. Langas yra antra bir\u017Eelio pus\u0117, atsargus Vilniaus \u012Fvertis; augal\u0173 kataloge nurodytas tik pagrindinis liepos-rugpj\u016B\u010Dio sezonas."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "gooseberry.harvest.ripe",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-10",
        to: "08-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick ripe gooseberries",
        lt: "Sunokusi\u0173 agrast\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): harvest the remaining fruit once ripe for dessert use in July and August; varieties ripen from late June to early August. The window is a narrower, conservative estimate for Vilnius.",
        lt: "RHS (JK): likusias uogas skinkite sunokusias, valgymui, liepos ir rugpj\u016B\u010Dio m\u0117nesiais; veisl\u0117s noksta nuo bir\u017Eelio pabaigos iki rugpj\u016B\u010Dio prad\u017Eios. Langas yra siauresnis, atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow gooseberries",
        url: "https://www.rhs.org.uk/fruit/gooseberries",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/pear.json
var pear_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "pear",
  names: {
    en: "Pear",
    lt: "Kriau\u0161\u0117"
  },
  latin: "Pyrus communis",
  catalogName: "Kriau\u0161\u0117",
  varietyGroups: [
    {
      id: "summer",
      label: {
        en: "Summer varieties",
        lt: "Vasarin\u0117s veisl\u0117s"
      }
    },
    {
      id: "autumn",
      label: {
        en: "Autumn varieties",
        lt: "Rudenin\u0117s veisl\u0117s"
      }
    },
    {
      id: "winter",
      label: {
        en: "Winter varieties",
        lt: "\u017Diemin\u0117s veisl\u0117s"
      }
    }
  ],
  rules: [
    {
      id: "pear.prune.dormant",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 4
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-01",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Prune pear tree",
        lt: "Gen\u0117ti kriau\u0161\u0119"
      },
      reason: {
        en: "LAMMC pear guidance: main pruning from late winter, once hard frosts have passed, until the start of growth. RHS (UK) also prunes free-standing pears in winter; the narrower window is used.",
        lt: "LAMMC kriau\u0161i\u0173 rekomendacijos: pagrindinis gen\u0117jimas nuo \u017Eiemos pabaigos, pra\u0117jus stipriems \u0161al\u010Diams, iki vegetacijos prad\u017Eios. RHS (JK) laisvai augan\u010Dias kriau\u0161es taip pat si\u016Blo gen\u0117ti \u017Eiem\u0105; taikomas siauresnis langas."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.prune.formative",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Light pruning of young pear tree",
        lt: "Lengvas jaunos kriau\u0161\u0117s gen\u0117jimas"
      },
      reason: {
        en: "Newly planted trees are pruned in spring: remove strong unneeded shoots, shorten overlong ones, and keep pruning minimal so fruiting starts early.",
        lt: "Naujai pasodinti medeliai genimi pavasar\u012F: pa\u0161alinkite stiprius nereikalingus \u016Bglius, patrumpinkite per ilgus, gen\u0117kite minimaliai, kad anks\u010Diau prad\u0117t\u0173 der\u0117ti."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.fertilize.spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring feed for pear tree if needed",
        lt: "Pavasarinis kriau\u0161\u0117s tr\u0119\u0161imas, jei reikia"
      },
      reason: {
        en: "RHS (UK): regularly mulched trees usually need no extra feed; a general fertilizer in early spring is for poor harvests or visible deficiency only.",
        lt: "RHS (JK): reguliariai mul\u010Diuotoms kriau\u0161\u0117ms papildom\u0173 tr\u0105\u0161\u0173 paprastai nereikia; bendr\u0105sias tr\u0105\u0161as ankstyv\u0105 pavasar\u012F naudokite tik esant prastam derliui ar matomam tr\u016Bkumui."
      },
      springShiftable: true,
      source: {
        title: "RHS: How to grow pears",
        url: "https://www.rhs.org.uk/fruit/pears/grow-your-own?type=f",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.spray.pink-bud",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "04-28",
        to: "05-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pink-bud protection against scab",
        lt: "Apsauga nuo raupli\u0173 rausvo pumpuro tarpsniu"
      },
      reason: {
        en: "At the pink-bud stage the guidelines list protection against pear scab. Calendar dates are approximate for central Lithuania; the stage decides. Timing and purpose only; the engine adds the label notice.",
        lt: "Rausvo pumpuro tarpsniu gair\u0117se nurodyta apsauga nuo kriau\u0161i\u0173 raupli\u0173. Datos apytiksl\u0117s vidurio Lietuvai; lemia tarpsnis. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "pear.spray.post-bloom",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "06-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Post-bloom protection against scab and pear rust",
        lt: "Apsauga po \u017Eyd\u0117jimo nuo raupli\u0173 ir r\u016Bd\u017Ei\u0173"
      },
      reason: {
        en: "After petal fall the guidelines list protection against scab and pear rust. Calendar dates are approximate; check the stage before acting. Timing and purpose only; the engine adds the label notice.",
        lt: "Krintant vainiklapiams gair\u0117se nurodyta apsauga nuo raupli\u0173 ir kriau\u0161i\u0173 r\u016Bd\u017Ei\u0173. Datos apytiksl\u0117s; prie\u0161 darb\u0105 patikrinkite tarpsn\u012F. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "pear.water.young",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "09-01"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water young pear trees in dry weather",
        lt: "Laistyti jaunus medelius sausros metu (kriau\u0161\u0117)"
      },
      reason: {
        en: "RHS (UK): newly planted trees need watering during dry spells in their first years; once established they rarely do. Water only when the weather is dry.",
        lt: "RHS (JK): naujai pasodintus medelius reikia laistyti sausros metu pirmaisiais metais; \u012Fsitvirtin\u0119 jie retai reikalauja laistymo. Laistykite tik sausu oru."
      },
      springShiftable: false,
      source: {
        title: "RHS: How to grow pears",
        url: "https://www.rhs.org.uk/fruit/pears/grow-your-own?type=f",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.harvest.summer",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["summer"],
        regions: ["LT-central"]
      },
      window: {
        from: "08-01",
        to: "08-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick summer pears",
        lt: "Skinti vasarines kriau\u0161es"
      },
      reason: {
        en: "LAMMC lists the early cultivar Isolda for the first half of August.",
        lt: "LAMMC ankstyv\u0105 veisl\u0119 Isolda nurodo skinti rugpj\u016B\u010Dio pirm\u0105j\u0105 pus\u0119."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.harvest.autumn",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["autumn"],
        regions: ["LT-central"]
      },
      window: {
        from: "09-01",
        to: "09-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick autumn pears",
        lt: "Skinti rudenines kriau\u0161es"
      },
      reason: {
        en: "LAMMC lists autumn cultivars (for example Mramorin\u0117, Lukna, Konferencija) across September.",
        lt: "LAMMC rudenines veisles (pvz., Mramorin\u0117, Lukna, Konferencija) nurodo skinti per vis\u0105 rugs\u0117j\u012F."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "pear.harvest.winter",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["winter"],
        regions: ["LT-central"]
      },
      window: {
        from: "09-28",
        to: "10-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick winter pears",
        lt: "Skinti \u017Eiemines kriau\u0161es"
      },
      reason: {
        en: "LAMMC lists late cultivars such as Aleksandras Lukas from the end of September into October. The source text for the end date is unclear, so the earlier end is used.",
        lt: "LAMMC v\u0117lyvas veisles, pvz., Aleksandras Lukas, nurodo skinti nuo rugs\u0117jo pabaigos iki spalio. Pabaigos data \u0161altinyje neai\u0161ki, tod\u0117l taikoma ankstesn\u0117."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Kriau\u0161\u0117s. IKOK gair\u0117s (10 priedas, LAMMC projekto ataskaita, zum.lrv.lt)",
        url: "https://zum.lrv.lt/media/viesa/saugykla/2024/1/3w7zBheECNE.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/plum.json
var plum_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "plum",
  names: {
    en: "Plum",
    lt: "Slyva"
  },
  latin: "Prunus domestica",
  catalogName: "Slyva",
  varietyGroups: [],
  rules: [
    {
      id: "plum.prune.young",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "04-10",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Light pruning of young plum tree",
        lt: "Lengvas jaunos slyvos gen\u0117jimas"
      },
      reason: {
        en: "LAMMC: young trees are pruned lightly, main pruning from late winter to the start of growth. RHS (UK) advises against dormant-season pruning (silver leaf, canker) and prunes young trees in early spring after buds open. The later, narrower window is used.",
        lt: "LAMMC: jaunos slyvos genimos minimaliai, pagrindinis gen\u0117jimas nuo \u017Eiemos pabaigos iki vegetacijos prad\u017Eios. RHS (JK) nepataria gen\u0117ti ramyb\u0117s metu (sidabralig\u0117, v\u0117\u017Eys) ir jaunus medelius si\u016Blo gen\u0117ti ankstyv\u0105 pavasar\u012F atsiv\u0117rus pumpurams. Taikomas v\u0117lesnis, siauresnis langas."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Slyvos. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2023/02/ikok_gaires_slyvos_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "plum.prune.summer",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 4
        },
        regions: ["LT-central"]
      },
      window: {
        from: "07-15",
        to: "07-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Summer pruning of established plum tree",
        lt: "Suaugusios slyvos vasaros gen\u0117jimas"
      },
      reason: {
        en: "LAMMC: vigorous plums can be pruned in the second half of summer, which reduces growth. RHS (UK) places summer pruning of established plums in July; the overlap is used, and summer timing also avoids silver leaf risk in the dormant season.",
        lt: "LAMMC: stipriai augan\u010Dias slyvas galima gen\u0117ti antroje vasaros pus\u0117je, tai suma\u017Eina augim\u0105. RHS (JK) suaugusi\u0173 slyv\u0173 vasaros gen\u0117jim\u0105 nurodo liep\u0105; taikomas sutampantis langas, be to, vasaros gen\u0117jimas padeda i\u0161vengti sidabralig\u0117s rizikos ramyb\u0117s metu."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Slyvos. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2023/02/ikok_gaires_slyvos_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "plum.fertilize.spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring mulch and feed for plum tree if needed",
        lt: "Slyvos mul\u010Diavimas ir tr\u0119\u0161imas pavasar\u012F, jei reikia"
      },
      reason: {
        en: "RHS (UK): mulch with well-rotted organic matter in late winter or spring; extra fertilizer in early spring is only for poor harvests or visible deficiency.",
        lt: "RHS (JK): v\u0117lyv\u0105 \u017Eiem\u0105 ar pavasar\u012F pamul\u010Diuokite gerai supuvusia organine med\u017Eiaga; papildomas tr\u0119\u0161imas ankstyv\u0105 pavasar\u012F reikalingas tik esant prastam derliui ar matomam tr\u016Bkumui."
      },
      springShiftable: true,
      source: {
        title: "RHS: How to grow plums",
        url: "https://www.rhs.org.uk/fruit/plums/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "plum.spray.pre-bud-swell",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Preventive spray before bud swell",
        lt: "Prevencinis pur\u0161kimas prie\u0161 pumpur\u0173 brinkim\u0105"
      },
      reason: {
        en: "Before buds swell, a preventive treatment targets overwintering mites. Calendar dates are approximate for central Lithuania; the stage decides. Timing and purpose only; the engine adds the label notice.",
        lt: "Prie\u0161 pumpur\u0173 brinkim\u0105 atliekamas prevencinis apdorojimas nuo per\u017Eiemojan\u010Di\u0173 erki\u0173. Datos apytiksl\u0117s vidurio Lietuvai; lemia tarpsnis. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Slyvos. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2023/02/ikok_gaires_slyvos_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "plum.spray.post-bloom",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-12",
        to: "05-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Post-bloom protection against brown rot",
        lt: "Apsauga po \u017Eyd\u0117jimo nuo monilioz\u0117s"
      },
      reason: {
        en: "After petal fall the guidelines list protection against stone-fruit moniliosis (brown rot) and related leaf diseases. Calendar dates are approximate; later end chosen for caution. Timing and purpose only; the engine adds the label notice.",
        lt: "Krintant vainiklapiams gair\u0117se nurodyta apsauga nuo kaulavaisi\u0173 monilioz\u0117s ir kit\u0173 lap\u0173 lig\u0173. Datos apytiksl\u0117s; saugumo d\u0117lei pasirinkta v\u0117lesn\u0117 pabaiga. Tik laikas ir paskirtis; etiket\u0117s pastab\u0105 prideda sistema."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Slyvos. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2023/02/ikok_gaires_slyvos_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "plum.water.young",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "09-01"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water young plum trees in dry weather",
        lt: "Laistyti jaunus medelius sausros metu (slyva)"
      },
      reason: {
        en: "RHS (UK): newly planted trees need watering during dry spells in their first years; once established they rarely do. Water only when the weather is dry.",
        lt: "RHS (JK): naujai pasodintus medelius reikia laistyti sausros metu pirmaisiais metais; \u012Fsitvirtin\u0119 jie retai reikalauja laistymo. Laistykite tik sausu oru."
      },
      springShiftable: false,
      source: {
        title: "RHS: How to grow plums",
        url: "https://www.rhs.org.uk/fruit/plums/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "plum.harvest.main",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "08-10",
        to: "09-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Harvest plums",
        lt: "Skinti slyvas"
      },
      reason: {
        en: "LAMMC: in Lithuania plums ripen from late July to early October depending on cultivar; the narrower middle window is used.",
        lt: "LAMMC: Lietuvoje slyvos noksta nuo liepos pabaigos iki spalio prad\u017Eios, priklausomai nuo veisl\u0117s; taikomas siauresnis vidurinis langas."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Slyvos. Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s",
        url: "https://www.lammc.lt/data/public/uploads/2023/02/ikok_gaires_slyvos_sp.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/potato.json
var potato_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "potato",
  names: {
    en: "Potato",
    lt: "Bulv\u0117"
  },
  latin: "Solanum tuberosum",
  catalogName: "Bulv\u0117s",
  varietyGroups: [
    {
      id: "early",
      label: {
        en: "Early varieties",
        lt: "Ankstyvosios veisl\u0117s"
      }
    },
    {
      id: "maincrop",
      label: {
        en: "Maincrop (late) varieties",
        lt: "V\u0117lyvosios veisl\u0117s"
      }
    }
  ],
  rules: [
    {
      id: "potato.chit.early",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["early"]
      },
      window: {
        from: "03-15",
        to: "04-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Chit early seed potatoes",
        lt: "Ankstyv\u0173j\u0173 bulvi\u0173 s\u0117klini\u0173 gumb\u0173 daiginimas"
      },
      reason: {
        en: "Chitting is worthwhile for early varieties (RHS (UK), about four to six weeks before planting); maincrop varieties gain little. The window is approximate for Lithuania: it ends when early planting starts in late April. UK guidance, adapted for Lithuania.",
        lt: "Daiginti verta ankstyv\u0105sias veisles (RHS (UK), apie keturias-\u0161e\u0161ias savaites prie\u0161 sodinim\u0105); v\u0117lyvosioms nauda ma\u017Ea. Langas apytikslis Lietuvai: baigiasi prasid\u0117jus sodinimui baland\u017Eio pabaigoje. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow potatoes",
        url: "https://www.rhs.org.uk/vegetables/potatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.plant",
      taskType: "planting",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "04-21",
        to: "05-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Plant seed potatoes",
        lt: "S\u0117klini\u0173 bulvi\u0173 sodinimas"
      },
      reason: {
        en: "Plant when the soil at 10 cm depth has warmed to 7-8 degrees C (6 for chitted tubers); the best calendar time is the last third of April to the first third of May. Wait rather than plant into cold, wet soil (LAMMC IKOK guide for potatoes). Matches the plant catalog seed (April-May).",
        lt: "Sodinkite, kai 10 cm gylyje dirva su\u0161ilusi iki 7-8 laipsni\u0173 (daigintus gumbus - iki 6); geriausias kalendorinis laikas - baland\u017Eio tre\u010Dias ir gegu\u017E\u0117s pirmas de\u0161imtadieniai. Geriau palaukti, nei sodinti \u012F \u0161alt\u0105, \u0161lapi\u0105 dirv\u0105 (LAMMC IKOK gair\u0117s bulv\u0117ms). Atitinka augal\u0173 katalog\u0105 (balandis-gegu\u017E\u0117)."
      },
      springShiftable: true,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.hill.first",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-05",
        to: "06-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Hill up potatoes",
        lt: "Bulvi\u0173 kaupimas"
      },
      reason: {
        en: "Hilling and loosening between rows start when plants are 10-14 cm tall; avoid it once plants are in full bud or in flower, which can damage roots and stolons. Also covers tubers that begin to show (LAMMC IKOK guide for potatoes). Approximate: emergence from about early June. The plant catalog seed says twice a season; the source supports one early pass and no hilling in flower, so only one window is given.",
        lt: "Kaupti ir purenti tarpueilius pradedama, kai bulv\u0117s 10-14 cm auk\u0161\u010Dio; kai augalai pilnai butonizuojasi ar \u017Eydi, kaupti nerekomenduojama, nes galima pa\u017Eeisti \u0161aknis ir stolonus. Taip pat apkaupiami pasirodantys gumbai (LAMMC IKOK gair\u0117s bulv\u0117ms). Apytiksliai: sudygimas nuo bir\u017Eelio prad\u017Eios. Augal\u0173 kataloge nurodyta du kartus; \u0161altinis remia vien\u0105 ankstyv\u0105 kaupim\u0105 ir draud\u017Eia kaupti \u017Eydint, tod\u0117l pateiktas vienas langas."
      },
      springShiftable: true,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.water.dry",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-15",
        to: "08-15"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water potatoes in dry weather",
        lt: "Bulvi\u0173 laistymas sausu oru"
      },
      reason: {
        en: "Water potato plants in dry weather to secure a good crop (RHS (UK)). Approximate window covering tuber formation. UK guidance, adapted for Lithuania.",
        lt: "Sausu oru bulves laistykite, kad derlius b\u016Bt\u0173 geras (RHS (UK)). Langas apytikslis, apima gumb\u0173 formavim\u0105si. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow potatoes",
        url: "https://www.rhs.org.uk/vegetables/potatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.spray.blight",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-25",
        to: "08-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Late blight prevention check for potatoes",
        lt: "Bulvi\u0173 maro prevencijos patikra"
      },
      reason: {
        en: "Timing and purpose only: the canopy closes in late June and the humid microclimate favours late blight; any preventive treatment starts only after assessing disease risk and following a forecast service, not on a fixed date (LAMMC IKOK guide for potatoes). The window is conservative and ends before the maincrop haulm is removed.",
        lt: "Tik laikas ir paskirtis: bir\u017Eelio pabaigoje bulvienojai u\u017Edengia tarpuvagius ir dr\u0117gnas mikroklimatas palankus bulvi\u0173 marui; prevencinis apdorojimas pradedamas tik \u012Fvertinus ligos rizik\u0105 ir atsi\u017Evelgus \u012F prognoz\u0117s sistem\u0105, o ne pagal fiksuot\u0105 dat\u0105 (LAMMC IKOK gair\u0117s bulv\u0117ms). Langas atsargus ir baigiasi iki v\u0117lyv\u0173j\u0173 bulvi\u0173 lapijos \u0161alinimo."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "potato.harvest.any",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "07-10",
        to: "09-30"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Dig potatoes",
        lt: "Bulvi\u0173 kasimas"
      },
      reason: {
        en: "Digging time depends on the variety group: early varieties mature in about 65-90 days and late ones in 110-130 days or more (LAMMC IKOK guide for potatoes). Wide, approximate window for any variety, including unmapped ones; dig in warm weather when the skin is firm. For early and maincrop varieties the narrower reminders add detail.",
        lt: "Kasimo laikas priklauso nuo veisl\u0117s grup\u0117s: ankstyvosios veisl\u0117s subr\u0119sta per 65-90 dien\u0173, v\u0117lyvosios - per 110-130 dien\u0173 ar daugiau (LAMMC IKOK gair\u0117s bulv\u0117ms). Platus apytikslis langas bet kokiai veislei, \u012Fskaitant nepriskirtas; kaskite \u0161iltu oru, kai lupena tvirta. Ankstyvosioms ir v\u0117lyvosioms veisl\u0117ms yra siauresni priminimai."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.dig.early",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["early"]
      },
      window: {
        from: "07-10",
        to: "08-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Check early potatoes for digging",
        lt: "Ankstyv\u0173j\u0173 bulvi\u0173 paruo\u0161tumo patikra"
      },
      reason: {
        en: "Very early and early varieties mature in about 65-90 days (LAMMC IKOK guide for potatoes); planted in late April to early May they can be dug from early to mid July (approximate). Narrower reminder on top of the general digging task.",
        lt: "Labai ankstyvosios ir ankstyvosios veisl\u0117s subr\u0119sta per 65-90 dien\u0173 (LAMMC IKOK gair\u0117s bulv\u0117ms); pasodintos baland\u017Eio pabaigoje - gegu\u017E\u0117s prad\u017Eioje jos gali b\u016Bti kasamos nuo liepos prad\u017Eios iki vidurio (apytiksliai). Siauresnis priminimas prie bendros kasimo u\u017Eduoties."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.haulm.maincrop",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["maincrop"]
      },
      window: {
        from: "08-25",
        to: "09-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Cut maincrop potato haulm before lifting",
        lt: "V\u0117lyv\u0173j\u0173 bulvi\u0173 lapijos nukirtimas prie\u0161 kasim\u0105"
      },
      reason: {
        en: "Green haulm of late varieties is cut 7-10 days before digging; browned haulm 2-3 days before. This helps the skins set and lowers the chance of blight reaching tubers (LAMMC IKOK guide for potatoes). Window is approximate: late varieties take 110-130 days or more.",
        lt: "V\u0117lyv\u0173j\u0173 veisli\u0173 \u017Ealia lapija nukertama likus 7-10 dien\u0173 iki kasimo, parudavusi - likus 2-3 dienoms. Taip gumb\u0173 odel\u0117 sutvirt\u0117ja, ma\u017E\u0117ja maro suk\u0117l\u0117jo patekimo ant gumb\u0173 rizika (LAMMC IKOK gair\u0117s bulv\u0117ms). Langas apytikslis: v\u0117lyvosioms veisl\u0117ms reikia 110-130 dien\u0173 ar daugiau."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.lift.maincrop",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["maincrop"]
      },
      window: {
        from: "09-05",
        to: "09-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Lift maincrop potatoes in warm weather",
        lt: "V\u0117lyv\u0173j\u0173 bulvi\u0173 kasimas \u0161iltu oru"
      },
      reason: {
        en: "Lift in warm weather (above 12 degrees C), because cold tubers are very prone to damage; skin firmness and easy separation from the stolons show maturity (LAMMC IKOK guide for potatoes). Approximate window for late varieties planted in late April to early May; narrower reminder on top of the general digging task.",
        lt: "Kaskite \u0161iltu oru (vir\u0161 12 laipsni\u0173), nes \u0161alti gumbai labai lengvai pa\u017Eeid\u017Eiami; brand\u0105 rodo lupenos tvirtumas ir lengvas gumb\u0173 atsiskyrimas nuo stolon\u0173 (LAMMC IKOK gair\u0117s bulv\u0117ms). Langas apytikslis v\u0117lyvosioms veisl\u0117ms, pasodintoms baland\u017Eio pabaigoje - gegu\u017E\u0117s prad\u017Eioje; siauresnis priminimas prie bendros kasimo u\u017Eduoties."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Bulv\u0117s, 2-as leidimas, 2024",
        url: "https://www.lammc.lt/data/public/uploads/2025/12/2025_ikok_bulves_maketas.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "potato.store.maincrop",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["maincrop"]
      },
      window: {
        from: "09-10",
        to: "10-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Store potatoes cool",
        lt: "Bulvi\u0173 sand\u0117liavimas v\u0117siai"
      },
      reason: {
        en: "Potatoes keep best in winter at about 2-4 degrees C (Visuotin\u0117 lietuvi\u0173 enciklopedija). Approximate window right after lifting.",
        lt: "\u017Diem\u0105 bulv\u0117s geriausiai laikosi apie 2-4 laipsni\u0173 temperat\u016Broje (Visuotin\u0117 lietuvi\u0173 enciklopedija). Langas apytikslis, i\u0161kart po kasimo."
      },
      springShiftable: false,
      source: {
        title: "Visuotin\u0117 lietuvi\u0173 enciklopedija: Bulv\u0117s",
        url: "https://www.vle.lt/straipsnis/bulves/",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/raspberry.json
var raspberry_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "raspberry",
  names: {
    en: "Raspberry",
    lt: "Aviet\u0117"
  },
  latin: "Rubus idaeus",
  catalogName: "Aviet\u0117s",
  varietyGroups: [
    {
      id: "summer",
      label: {
        en: "Summer-fruiting (fruit on two-year canes)",
        lt: "Vasarin\u0117s (dera ant dvime\u010Di\u0173 stieb\u0173)"
      }
    },
    {
      id: "autumn",
      label: {
        en: "Autumn-fruiting (remontant, fruit on first-year canes)",
        lt: "Remontantin\u0117s (dera ant vienme\u010Di\u0173 stieb\u0173)"
      }
    }
  ],
  rules: [
    {
      id: "raspberry.prune.summer.fruited-canes",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["summer"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-25",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Cut fruited canes to the ground",
        lt: "I\u0161der\u0117jusi\u0173 stieb\u0173 nupjovimas iki \u017Eem\u0117s"
      },
      reason: {
        en: "LAMMC IKOK guide: on varieties fruiting on two-year canes, the canes that have fruited are cut to the ground right after harvest; at the same time any surplus of first-year shoots is removed, dropping the weakest. The guide gives no dates; the window starts in late July and is an approximate, conservative Vilnius estimate.",
        lt: "LAMMC IKOK gair\u0117s: veisl\u0117se, deran\u010Diose ant dvime\u010Di\u0173 stieb\u0173, i\u0161der\u0117j\u0119 stiebai nukerpami iki \u017Eem\u0117s tuoj po derliaus nu\u0117mimo; tuo pat metu pa\u0161alinamas vienme\u010Di\u0173 \u016Bgli\u0173 perteklius, atsisakant silpniausi\u0173. Gair\u0117se dat\u0173 n\u0117ra; langas prasideda liepos pabaigoje ir yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.prune.summer.spring-tidy",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["summer"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring: set the cane count and trim the tops",
        lt: "Pavasaris: sureguliuokite stieb\u0173 skai\u010Di\u0173 ir patrumpinkite vir\u0161\u016Bnes"
      },
      reason: {
        en: "LAMMC IKOK guide: the next spring the final number of fruiting canes is set by removing those killed by frost, damaged mechanically, or affected by disease or pests, and the tops of long canes are shortened. The guide gives no dates; the window is an approximate, conservative Vilnius estimate.",
        lt: "LAMMC IKOK gair\u0117s: kit\u0105 pavasar\u012F galutinai sureguliuojamas deran\u010Di\u0173 stieb\u0173 skai\u010Dius pa\u0161alinant i\u0161\u0161alusius, mechani\u0161kai pa\u017Eeistus, lig\u0173 ar kenk\u0117j\u0173 paveiktus, o ilg\u0173 stieb\u0173 vir\u0161\u016Bn\u0117s patrumpinamos. Gair\u0117se dat\u0173 n\u0117ra; langas yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.prune.autumn.cut-all",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["autumn"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Cut all remontant canes to the ground",
        lt: "Vis\u0173 remontantini\u0173 avie\u010Di\u0173 stieb\u0173 nupjovimas iki \u017Eem\u0117s"
      },
      reason: {
        en: "LAMMC IKOK guide: remontant raspberries are usually grown so that after harvest all canes are removed, in late autumn or early spring, and fruit forms only on new canes; this avoids canes freezing in winter. This rule schedules the early-spring option; the guide gives no dates, so the mid-March start is an approximate, conservative Vilnius estimate.",
        lt: "LAMMC IKOK gair\u0117s: remontantin\u0117s aviet\u0117s da\u017Eniausiai auginamos taip, kad po derliaus nu\u0117mimo v\u0117lyv\u0105 ruden\u012F ar ankstyv\u0105 pavasar\u012F pa\u0161alinami visi stiebai, o uogos u\u017Eauga tik ant nauj\u0173 stieb\u0173; taip i\u0161vengiama stieb\u0173 i\u0161\u0161alimo \u017Eiem\u0105. Taisykl\u0117 planuoja ankstyvo pavasario variant\u0105; gair\u0117se dat\u0173 n\u0117ra, tod\u0117l kovo vidurys yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.prune.autumn.thin-new",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["autumn"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "06-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Thin the new shoots, keep the strongest",
        lt: "Praretinkite naujus \u016Bglius, palikite stipriausius"
      },
      reason: {
        en: "LAMMC IKOK guide: the next spring, once the new shoots have grown, the excess is removed, dropping the weakest first and keeping the density needed. The guide gives no dates; the window is an approximate, conservative Vilnius estimate.",
        lt: "LAMMC IKOK gair\u0117s: kit\u0105 pavasar\u012F, kai naujieji \u016Bgliai paaugs, perteklius pa\u0161alinamas, pirmiausia atsisakant silpniausi\u0173 ir i\u0161laikant reikiam\u0105 tank\u012F. Gair\u0117se dat\u0173 n\u0117ra; langas yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.fertilize.nitrogen-spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring nitrogen feed (check soil first)",
        lt: "Pavasario azoto tr\u0105\u0161a (pirmiausia patikrinkite dirvo\u017Eem\u012F)"
      },
      reason: {
        en: "LAMMC IKOK guide: nitrogen fertiliser is applied in early spring; where a larger amount is needed, most is given early and the rest from the end of May to early June. The decision rests on soil and leaf analysis, and chlorine-free fertilisers are used. Only the early-spring step is scheduled; the window is an approximate Vilnius estimate.",
        lt: "LAMMC IKOK gair\u0117s: azoto tr\u0105\u0161omis tr\u0119\u0161iama anksti pavasar\u012F; jei reikia daugiau tr\u0105\u0161\u0173, did\u017Eioji dalis beriama anksti, likusi nuo gegu\u017E\u0117s pabaigos iki bir\u017Eelio prad\u017Eios. Sprendimas grind\u017Eiamas dirvo\u017Eemio ir lap\u0173 analize, naudojamos chloro neturin\u010Dios tr\u0105\u0161os. Planuojamas tik ankstyvo pavasario \u017Eingsnis; langas yra apytikslis Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.mulch.spring",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Mulch the rows, keep mulch off the canes",
        lt: "Pamul\u010Diuokite eiles, mul\u010Dio ned\u0117kite prie stieb\u0173"
      },
      reason: {
        en: "RHS (UK): apply a layer of 5 to 7.5 cm of mulch in late winter or early spring and keep it clear of the stems. The window starts in late March as a conservative choice for Vilnius.",
        lt: "RHS (JK): v\u0117lyv\u0105 \u017Eiem\u0105 ar ankstyv\u0105 pavasar\u012F paskleiskite 5-7,5 cm mul\u010Dio sluoksn\u012F ir ned\u0117kite jo prie stieb\u0173. Langas prasideda kovo pabaigoje, atsargus Vilniaus pasirinkimas."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow raspberries",
        url: "https://www.rhs.org.uk/fruit/raspberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.water.fruit-development",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "06-01",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Water in dry spells while fruit develops",
        lt: "Sausros metu laistykite, kol vystosi uogos"
      },
      reason: {
        en: "LAMMC IKOK guide: raspberries are sensitive to lack of moisture; on light sandy soils they are usually watered, and on heavier soils when it has not rained for a long time. Drip irrigation is preferred because it keeps foliage dry and limits disease. The guide gives no dates; the summer window is an approximate, conservative estimate.",
        lt: "LAMMC IKOK gair\u0117s: aviet\u0117s jautrios dr\u0117gm\u0117s tr\u016Bkumui; lengvuose sm\u0117linguose dirvo\u017Eemiuose paprastai laistomos, o sunkesniuose, kai ilgai nelyja. Pa\u017Eangiausias b\u016Bdas yra la\u0161elinis, nes lapai lieka sausi ir ma\u017Eiau plinta ligos. Gair\u0117se dat\u0173 n\u0117ra; vasaros langas yra apytikslis atsargus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.spray.bud-moth",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "04-10",
        to: "05-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Raspberry bud moth: early-spring treatment timing",
        lt: "Avietin\u0117 pumpurin\u0117 kandis: ankstyvo pavasario pur\u0161kimo laikas"
      },
      reason: {
        en: "Purpose: protect buds from raspberry bud moth larvae, which in early spring, as buds swell, gnaw the main buds from the inside. LAMMC IKOK guide: treatment is applied as the leaves unfold. The window is approximate, converted from that stage to a Vilnius date, and shifts with spring timing.",
        lt: "Paskirtis: apsaugoti pumpurus nuo avie\u010Di\u0173 pumpurin\u0117s kandies vik\u0161r\u0173, kurie anksti pavasar\u012F, pumpurams brinkstant, grau\u017Eia pagrindinius pumpurus i\u0161 vidaus. LAMMC IKOK gair\u0117s: pur\u0161kiama lapams skleid\u017Eiantis. Langas apytikslis, perskai\u010Diuotas i\u0161 \u0161io tarpsnio \u012F Vilniaus dat\u0105 ir kei\u010Diasi pagal pavasario laik\u0105."
      },
      springShiftable: true,
      source: {
        title: "LAMMC: Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s. Aviet\u0117s (Valiu\u0161kait\u0117, Lanauskas)",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_avietes.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "raspberry.harvest.summer",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["summer"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-01",
        to: "08-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick summer-fruiting raspberries",
        lt: "Vasarini\u0173 avie\u010Di\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): early summer-fruiting varieties crop from June and later ones can run into September. The window is narrower than that and is a conservative Vilnius estimate; late varieties may fruit after it. The plant catalog shows only the main July-September season.",
        lt: "RHS (JK): ankstyvos vasarin\u0117s veisl\u0117s dera nuo bir\u017Eelio, o v\u0117lesn\u0117s gali t\u0119stis iki rugs\u0117jo. Langas siauresnis ir yra atsargus Vilniaus \u012Fvertis; v\u0117lyvos veisl\u0117s gali der\u0117ti ir po jo. Augal\u0173 kataloge nurodytas tik pagrindinis liepos-rugs\u0117jo sezonas."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow raspberries",
        url: "https://www.rhs.org.uk/fruit/raspberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "raspberry.harvest.autumn",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["autumn"],
        regions: ["LT-central"]
      },
      window: {
        from: "08-20",
        to: "10-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick autumn-fruiting raspberries",
        lt: "Remontantini\u0173 avie\u010Di\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): autumn-fruiting raspberries usually start in August and often continue into October. The window is narrower than that and is a conservative Vilnius estimate; the plant catalog shows only the main July-September raspberry season.",
        lt: "RHS (JK): remontantin\u0117s aviet\u0117s da\u017Eniausiai pradeda der\u0117ti rugpj\u016Bt\u012F ir da\u017Enai t\u0119sia iki spalio. Langas siauresnis ir yra atsargus Vilniaus \u012Fvertis; augal\u0173 kataloge nurodytas tik pagrindinis avie\u010Di\u0173 liepos-rugs\u0117jo sezonas."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow raspberries",
        url: "https://www.rhs.org.uk/fruit/raspberries",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/red-currant.json
var red_currant_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "red-currant",
  names: {
    en: "Red currant",
    lt: "Raudonieji serbentai"
  },
  latin: "Ribes rubrum",
  catalogName: null,
  varietyGroups: [],
  rules: [
    {
      id: "red-currant.prune.formative",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Shape young red currant bushes",
        lt: "Jaun\u0173 raudon\u0173j\u0173 serbent\u0173 kr\u016Bm\u0173 formavimas"
      },
      reason: {
        en: "RHS (UK): in year one keep up to five strong, well-spaced shoots, cut them back and remove shoots from the short main stem; in late winter of year two halve last year's growth and choose more outward shoots, aiming for an open bush of eight to ten main branches. Window is an approximate, conservative Vilnius estimate for the dormant period.",
        lt: "RHS (JK): pirmais metais palikite iki penki\u0173 stipri\u0173, tolygiai i\u0161sid\u0117s\u010Diusi\u0173 \u016Bgli\u0173, juos patrumpinkite ir pa\u0161alinkite \u016Bglius nuo trumpo kamieno; antr\u0173 met\u0173 \u017Eiemos pabaigoje perpus patrumpinkite pra\u0117jusi\u0173 met\u0173 prieaug\u012F ir pasirinkite daugiau \u012F i\u0161or\u0119 augan\u010Di\u0173 \u016Bgli\u0173, siekdami atviro kr\u016Bmo su a\u0161tuoniomis de\u0161im\u010Dia pagrindini\u0173 \u0161ak\u0173. Langas yra apytikslis atsargus ramyb\u0117s laikotarpio Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Pruning redcurrants and whitecurrants",
        url: "https://www.rhs.org.uk/fruit/redcurrants/redcurrant-pruning-and-training",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "red-currant.prune.renewal",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "03-15",
        to: "04-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Prune red currant, replace older branches",
        lt: "Raudon\u0173j\u0173 serbent\u0173 gen\u0117jimas, senesni\u0173 \u0161ak\u0173 keitimas"
      },
      reason: {
        en: "RHS (UK): prune every year in late winter to early spring while dormant, before growth shows, and each year or every other year remove one or two older, less fruitful branches so strong replacements grow. Timing guidance differs between regions, so this uses the narrower dormant window, an approximate Vilnius estimate.",
        lt: "RHS (JK): gen\u0117kite kasmet \u017Eiemos pabaigoje ar ankstyv\u0105 pavasar\u012F ramyb\u0117s metu, prie\u0161 pasirodant augimui, o kasmet ar kas antrus metus pa\u0161alinkite vien\u0105 ar dvi senesnes, ma\u017Eiau deran\u010Dias \u0161akas, kad augt\u0173 stipr\u016Bs pakaitiniai \u016Bgliai. Patarimai d\u0117l laiko \u012Fvairiuose regionuose skiriasi, tod\u0117l naudojamas siauresnis ramyb\u0117s langas, apytikslis Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): Pruning redcurrants and whitecurrants",
        url: "https://www.rhs.org.uk/fruit/redcurrants/redcurrant-pruning-and-training",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "red-currant.fertilize.early-spring",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "03-25",
        to: "04-25"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Spring mulch, and feed only if crops are poor",
        lt: "Pavasar\u012F mul\u010Diuokite, tr\u0119\u0161kite tik jei derlius prastas"
      },
      reason: {
        en: "RHS (UK): spread at least 5 cm of organic mulch on in-ground bushes; regularly mulched bushes need no routine feeding, and if harvests are poor an organic granular fertiliser is applied in early spring. The RHS (UK) gives mulching as November to February and no date for feeding; late March is a conservative Vilnius start after the thaw.",
        lt: "RHS (JK): ant gruntini\u0173 kr\u016Bm\u0173 paskleiskite bent 5 cm organinio mul\u010Dio; reguliariai mul\u010Diuojam\u0173 kr\u016Bm\u0173 \u012Fprastai tr\u0119\u0161ti nereikia, o jei derlius prastas, ankstyv\u0105 pavasar\u012F naudojamos organin\u0117s granuliuotos tr\u0105\u0161os. RHS (JK) mul\u010Diavim\u0105 nurodo lapkri\u010Dio-vasario m\u0117nesiais, o tr\u0119\u0161imo datos nenurodo; kovo pabaiga yra atsargi Vilniaus prad\u017Eia po atlyd\u017Eio."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow redcurrants",
        url: "https://www.rhs.org.uk/fruit/redcurrants/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "red-currant.water.young-bushes",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          max: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "05-01",
        to: "08-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Water young bushes in dry spells",
        lt: "Sausros metu laistykite jaunus kr\u016Bmus"
      },
      reason: {
        en: "RHS (UK): water newly planted bushes regularly in dry spells during the first couple of years; established in-ground bushes need no routine watering. The RHS gives no months; the summer window is a conservative estimate.",
        lt: "RHS (JK): naujai pasodintus kr\u016Bmus pirmus por\u0105 met\u0173 sausros metu laistykite reguliariai; \u012Fsitvirtinusi\u0173 gruntini\u0173 kr\u016Bm\u0173 \u012Fprastai laistyti nereikia. RHS m\u0117nesi\u0173 nenurodo; vasaros langas yra atsargus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow redcurrants",
        url: "https://www.rhs.org.uk/fruit/redcurrants/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "red-currant.harvest.main",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-10",
        to: "08-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick red currants",
        lt: "Raudon\u0173j\u0173 serbent\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): fruit is usually ready from July, with early, mid-season and late varieties ripening in succession through to late August; net bushes as soon as fruit starts to change colour. The window is narrower than the RHS range and is a conservative estimate for Vilnius.",
        lt: "RHS (JK): uogos paprastai sunoksta nuo liepos, ankstyvos, vidutin\u0117s ir v\u0117lyvos veisl\u0117s noksta paeiliui iki rugpj\u016B\u010Dio pabaigos; kr\u016Bmus u\u017Edenkite tinklu, kai tik uogos pradeda keisti spalv\u0105. Langas siauresnis nei RHS nurodytas intervalas ir yra atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow redcurrants",
        url: "https://www.rhs.org.uk/fruit/redcurrants/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/strawberry.json
var strawberry_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "strawberry",
  names: {
    en: "Strawberry",
    lt: "Bra\u0161k\u0117"
  },
  latin: "Fragaria x ananassa",
  catalogName: "Bra\u0161k\u0117s",
  varietyGroups: [
    {
      id: "june-bearing",
      label: {
        en: "June-bearing (one main crop)",
        lt: "Vasarin\u0117s (vienas pagrindinis der\u0117jimas)"
      }
    },
    {
      id: "everbearing",
      label: {
        en: "Everbearing (remontant)",
        lt: "Remontantin\u0117s (dera pakartotinai)"
      }
    }
  ],
  rules: [
    {
      id: "strawberry.renovate.post-harvest",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["june-bearing"],
        ageYears: {
          min: 1
        },
        regions: ["LT-central"]
      },
      window: {
        from: "07-20",
        to: "08-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Optional: cut old leaves after harvest",
        lt: "Neprivaloma: po derliaus nupjaukite senus lapus"
      },
      reason: {
        en: "Optional, mixed evidence. Luke (Finland, a conference slide, cooler climate): new leaves should grow before flower-bud development starts, before mid-August, and mowing always reduced grey mould. Old trials: removing leaves right after harvest had no yield effect in 1961, but mowing in late August cut yield by a third, and in 1969-71 post-harvest mowing reduced yield and berry size at two sites.",
        lt: "Neprivaloma, nevienareik\u0161miai duomenys. Luke (Suomija, konferencijos skaidr\u0117, v\u0117sesnis klimatas): nauji lapai turi i\u0161augti iki \u017Eiedpumpuri\u0173 vystymosi prad\u017Eios, iki rugpj\u016B\u010Dio vidurio, o nupjovimas visada ma\u017Eino pilk\u0105j\u012F puvin\u012F. Senuose bandymuose lap\u0173 \u0161alinimas i\u0161kart po derliaus 1961 m. derliui \u012Ftakos netur\u0117jo, bet nupjovimas rugpj\u016B\u010Dio pabaigoje j\u012F suma\u017Eino tre\u010Ddaliu, o 1969-71 m. po derliaus nupjovimas dviejose vietose suma\u017Eino derli\u0173 ir uog\u0173 dyd\u012F."
      },
      springShiftable: false,
      source: {
        title: "Rantanen M. (Luke, Finland): Mansikan syyshoito (SataVarMa), 2017",
        url: "https://proagria.fi/uploads/m._rantanen_mansikan_syyshoito_2022-06-13-124323_jrow.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.fertilize.autumn-nitrogen",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["june-bearing"],
        regions: ["LT-central"]
      },
      window: {
        from: "08-20",
        to: "09-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Late-summer nitrogen feed (timing matters)",
        lt: "V\u0117lyvos vasaros azoto tr\u0105\u0161a (svarbus laikas)"
      },
      reason: {
        en: "Preliminary, still under trial in the source (Luke, Finland, a conference slide). It cites a Norwegian study: autumn nitrogen raised flower numbers, best about a week after flower induction, which is variety-specific; Finnish samples show induction from mid-August. The window is deliberately narrow and a conservative Vilnius estimate from a cooler climate; check local advice.",
        lt: "Preliminarus, \u0161altinyje dar bandomas patarimas (Luke, Suomija, konferencijos skaidr\u0117). Cituojamas Norvegijos tyrimas: rudens azotas didino \u017Eied\u0173 skai\u010Di\u0173, geriausia ma\u017Edaug savait\u0119 po \u017Eied\u0173 indukcijos, kuri priklauso nuo veisl\u0117s; Suomijos m\u0117giniuose indukcija prasideda nuo rugpj\u016B\u010Dio vidurio. Langas s\u0105moningai siauras, atsargus Vilniaus \u012Fvertis i\u0161 v\u0117sesnio klimato; patikrinkite vietinius patarimus."
      },
      springShiftable: false,
      source: {
        title: "Rantanen M. (Luke, Finland): Mansikan syyshoito (SataVarMa), 2017",
        url: "https://proagria.fi/uploads/m._rantanen_mansikan_syyshoito_2022-06-13-124323_jrow.pdf",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.mulch.straw",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-15",
        to: "06-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Lay dry straw under the fruit",
        lt: "Po uogomis paklokite saus\u0173 \u0161iaud\u0173"
      },
      reason: {
        en: "RHS (UK): apply dry straw once fruit starts to develop, to keep berries clean and dry, and remove it in autumn because damp straw can harbour fungal disease, slugs and snails. The RHS gives no dates; the window is an approximate, conservative Vilnius estimate.",
        lt: "RHS (JK): kai pradeda vystytis uogos, paklokite saus\u0173 \u0161iaud\u0173, kad uogos likt\u0173 \u0161varios ir sausos, o ruden\u012F juos pa\u0161alinkite, nes dr\u0117gni \u0161iaudai gali kaupti grybines ligas, sraiges ir \u0161liu\u017Eus. RHS dat\u0173 nenurodo; langas yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.water.dry-spells",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"],
        regions: ["LT-central"]
      },
      window: {
        from: "05-20",
        to: "07-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Water in dry spells, keep crown and fruit dry",
        lt: "Sausros metu laistykite, nedr\u0117kinkite \u0161akn\u0173 kaklelio ir uog\u0173"
      },
      reason: {
        en: "RHS (UK): water during prolonged dry spells in the growing season, in the morning, avoiding wetting the crown and fruit. The RHS gives no stage-specific dates; the window spans flowering to harvest and is a conservative Vilnius estimate.",
        lt: "RHS (JK): ilg\u0173 sausr\u0173 metu auginimo sezonu laistykite ryte, nedr\u0117kindami \u0161akn\u0173 kaklelio ir uog\u0173. RHS konkre\u010Di\u0173 tarpsni\u0173 dat\u0173 nenurodo; langas apima laikotarp\u012F nuo \u017Eyd\u0117jimo iki derliaus ir yra atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.harvest.june-bearing",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["june-bearing"],
        regions: ["LT-central"]
      },
      window: {
        from: "06-10",
        to: "07-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick June-bearing strawberries",
        lt: "Vasarini\u0173 bra\u0161ki\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): summer-fruiting strawberries crop from roughly early June to early August with a two to three week peak; early, mid and late varieties extend it. The window is a narrower, conservative estimate for Vilnius.",
        lt: "RHS (JK): vasarin\u0117s bra\u0161k\u0117s dera ma\u017Edaug nuo bir\u017Eelio prad\u017Eios iki rugpj\u016B\u010Dio prad\u017Eios su dviej\u0173 trij\u0173 savai\u010Di\u0173 vir\u0161\u016Bne; ankstyvos, vidutin\u0117s ir v\u0117lyvos veisl\u0117s j\u0105 prat\u0119sia. Langas siauresnis, atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.harvest.everbearing",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["everbearing"],
        regions: ["LT-central"]
      },
      window: {
        from: "07-01",
        to: "09-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Pick everbearing strawberries",
        lt: "Remontantini\u0173 bra\u0161ki\u0173 derliaus nu\u0117mimas"
      },
      reason: {
        en: "RHS (UK): perpetual strawberries give small flushes from early summer until early autumn, possibly until the first autumn frosts. The window runs July to September as a conservative Vilnius estimate; the plant catalog shows only the main June-July season.",
        lt: "RHS (JK): remontantin\u0117s bra\u0161k\u0117s duoda nedideles derliaus bangas nuo ankstyvos vasaros iki ankstyvo rudens, galb\u016Bt iki pirm\u0173j\u0173 rudens \u0161aln\u0173. Langas apima liep\u0105-rugs\u0117j\u012F, atsargus Vilniaus \u012Fvertis; augal\u0173 kataloge nurodytas tik pagrindinis bir\u017Eelio-liepos sezonas."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.cleanup.everbearing",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["everbearing"],
        regions: ["LT-central"]
      },
      window: {
        from: "09-20",
        to: "10-20"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Tidy everbearing plants, do not cut back",
        lt: "Sutvarkykite remontantines bra\u0161kes, nekirpkite lap\u0173"
      },
      reason: {
        en: "RHS (UK): do not cut back perpetual strawberries; just remove dead, damaged or diseased leaves in the end-of-season clear-up, and take off straw in autumn. The RHS gives no dates; the window is an approximate, conservative Vilnius estimate.",
        lt: "RHS (JK): remontantini\u0173 bra\u0161ki\u0173 nekirpkite; per sezono pabaigos tvarkym\u0105 pa\u0161alinkite tik negyvus, pa\u017Eeistus ar ligotus lapus, o ruden\u012F nuimkite \u0161iaudus. RHS dat\u0173 nenurodo; langas yra apytikslis atsargus Vilniaus \u012Fvertis."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "strawberry.renew.bed",
      taskType: "planting",
      appliesTo: {
        varietyGroups: ["*"],
        ageYears: {
          min: 3
        },
        regions: ["LT-central"]
      },
      window: {
        from: "08-01",
        to: "09-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Plant a new bed with fresh plants",
        lt: "\u012Erenkite nauj\u0105 lysv\u0119 i\u0161 nauj\u0173 daig\u0173"
      },
      reason: {
        en: "RHS (UK): a bed usually stays healthy for up to four years, so replant every three or four years in a new location to avoid disease build-up, using runners (late summer is the ideal time to propagate) or new plants; plant in August or September. This rule uses three years, the narrower option.",
        lt: "RHS (JK): lysv\u0117 paprastai i\u0161lieka sveika iki ketveri\u0173 met\u0173, tod\u0117l sodinkite i\u0161 naujo kas treji ar ketveri metai naujoje vietoje, kad nesikaupt\u0173 ligos, naudodami \u016Bsus (geriausias dauginimo laikas v\u0117lyva vasara) arba naujus daigus; sodinkite rugpj\u016Bt\u012F ar rugs\u0117j\u012F. Taisykl\u0117 naudoja trejus metus, siauresn\u012F variant\u0105."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow strawberries",
        url: "https://www.rhs.org.uk/fruit/strawberries",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// data/care-rules/tomato.json
var tomato_default = {
  $schema: "./rules.schema.json",
  schemaVersion: 1,
  species: "tomato",
  names: {
    en: "Tomato",
    lt: "Pomidoras"
  },
  latin: "Solanum lycopersicum",
  catalogName: "Pomidorai",
  varietyGroups: [
    {
      id: "determinate",
      label: {
        en: "Determinate (bush) varieties",
        lt: "Determinantin\u0117s (kr\u016Bmin\u0117s) veisl\u0117s"
      }
    },
    {
      id: "indeterminate",
      label: {
        en: "Indeterminate (cordon) varieties",
        lt: "Neribotai augan\u010Dios (auk\u0161ta\u016Bg\u0117s) veisl\u0117s"
      }
    }
  ],
  rules: [
    {
      id: "tomato.sow.indoors",
      taskType: "sowing",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "03-25",
        to: "04-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Sow tomato seed indoors",
        lt: "Pomidor\u0173 s\u0117kl\u0173 s\u0117ja namuose"
      },
      reason: {
        en: "RHS (UK) gives late March to early April for tomatoes grown outdoors. The window is kept narrow so seedlings are not ready before it is safe to plant out. Approximate. UK guidance, adapted for Lithuania.",
        lt: "RHS (UK) nurodo lauke auginam\u0173 pomidor\u0173 s\u0117j\u0105 kovo pabaigoje - baland\u017Eio prad\u017Eioje. Langas siauras, kad daigai neperaugt\u0173 iki saugaus sodinimo. Apytiksliai. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.harden-off",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "05-15",
        to: "05-31"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Harden off tomato seedlings",
        lt: "Pomidor\u0173 daig\u0173 gr\u016Bdinimas"
      },
      reason: {
        en: "Tomatoes are tender, so seedlings are acclimatised to outdoor conditions gradually before planting out (RHS (UK)). The window is an approximate lead-in to the planting-out window. UK guidance, adapted for Lithuania.",
        lt: "Pomidorai jautr\u016Bs \u0161al\u010Diui, tod\u0117l prie\u0161 sodinim\u0105 daigai palaipsniui pratinami prie lauko s\u0105lyg\u0173 (RHS (UK)). Langas apytiksliai yra pasiruo\u0161imas prie\u0161 sodinim\u0105 \u012F lauk\u0105. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.plant-out",
      taskType: "planting",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "05-25",
        to: "06-10"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Plant tomatoes out after frost",
        lt: "Pomidor\u0173 daig\u0173 sodinimas \u012F lauk\u0105 po \u0161aln\u0173"
      },
      reason: {
        en: "Seedlings about 20-30 cm tall are planted out in late May to early June (Visuotin\u0117 lietuvi\u0173 enciklopedija). The window is shifted with the garden's spring offset and should only be used once frost risk has passed.",
        lt: "Ma\u017Edaug 20-30 cm auk\u0161\u010Dio daigai sodinami gegu\u017E\u0117s pabaigoje - bir\u017Eelio prad\u017Eioje (Visuotin\u0117 lietuvi\u0173 enciklopedija). Langas kei\u010Diasi pagal sodo pavasario poslink\u012F; sodinti reikia tik pra\u0117jus \u0161aln\u0173 pavojui."
      },
      springShiftable: true,
      source: {
        title: "Visuotin\u0117 lietuvi\u0173 enciklopedija: Pomidorai",
        url: "https://www.vle.lt/straipsnis/pomidorai/",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.support.indeterminate",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["indeterminate"]
      },
      window: {
        from: "05-25",
        to: "06-15"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Tie tall tomatoes to a support",
        lt: "Auk\u0161ta\u016Bgi\u0173 pomidor\u0173 priri\u0161imas prie atramos"
      },
      reason: {
        en: "Indeterminate (cordon) tomatoes grow tall and need a tall stake or string, tied in as the stem grows (RHS (UK)). Set the support at planting; the window follows the planting-out window. UK guidance, adapted for Lithuania.",
        lt: "Neribotai augantiems (auk\u0161ta\u016Bgiams) pomidorams reikia auk\u0161tos atramos ar virvel\u0117s, prie kurios stiebas ri\u0161amas augant (RHS (UK)). Atram\u0105 geriausia \u012Frengti sodinant; langas seka sodinimo lang\u0105. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.support.determinate",
      taskType: "other",
      appliesTo: {
        varietyGroups: ["determinate"]
      },
      window: {
        from: "05-25",
        to: "06-30"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Give bush tomatoes short supports",
        lt: "Kr\u016Bmini\u0173 pomidor\u0173 trumpos atramos"
      },
      reason: {
        en: "Determinate (bush) tomatoes are compact; their side shoots are left in place and only short canes are needed for heavy crops (RHS (UK)). Differs from tall varieties, which need tall supports and side-shoot removal. UK guidance, adapted for Lithuania.",
        lt: "Determinantiniai (kr\u016Bminiai) pomidorai kompakti\u0161ki: \u0161oniniai \u016Bgliai paliekami, sunkiam derliui pakanka trump\u0173 kuoliuk\u0173 (RHS (UK)). Skiriasi nuo auk\u0161ta\u016Bgi\u0173, kuriems reikia auk\u0161t\u0173 atram\u0173 ir \u016Bgli\u0173 \u0161alinimo. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: true,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.pinch.sideshoots",
      taskType: "pruning",
      appliesTo: {
        varietyGroups: ["indeterminate"]
      },
      window: {
        from: "06-15",
        to: "08-31"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Pinch out tomato side shoots",
        lt: "Pomidor\u0173 \u0161onini\u0173 \u016Bgli\u0173 (pasyni\u0173) \u0161alinimas"
      },
      reason: {
        en: "Only indeterminate (cordon) tomatoes need side shoots pinched out, checked regularly with watering, so the plant stays on one main stem (RHS (UK)). Bush varieties keep theirs. Window is approximate: from a few weeks after planting out to the end of August. UK guidance, adapted for Lithuania.",
        lt: "\u0160oninius \u016Bglius (pasynius) reikia \u0161alinti tik neribotai augan\u010Dioms (auk\u0161ta\u016Bg\u0117ms) veisl\u0117ms, tikrinant reguliariai kartu su laistymu, kad augalas augt\u0173 viena stiebu (RHS (UK)). Kr\u016Bmin\u0117s veisl\u0117s j\u0173 ne\u0161alinamos. Langas apytikslis: kelios savait\u0117s po sodinimo iki rugpj\u016B\u010Dio pabaigos. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.water.even",
      taskType: "watering",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "06-15",
        to: "09-15"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Water tomatoes evenly",
        lt: "Tolygus pomidor\u0173 laistymas"
      },
      reason: {
        en: "Keep soil evenly moist; uneven watering can cause fruit splitting and blossom end rot. (RHS (UK)). UK guidance, adapted for Lithuania.",
        lt: "Dirva turi b\u016Bti tolygiai dr\u0117gna; netolygus laistymas gali sukelti vaisi\u0173 skilin\u0117jim\u0105 ir vir\u0161\u016Bnin\u012F puvin\u012F. (RHS (UK)). Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.fertilize.fruiting",
      taskType: "fertilizing",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "07-01",
        to: "08-15"
      },
      recurrence: {
        freq: "weekly",
        interval: 2
      },
      title: {
        en: "Feed container tomatoes once fruit sets",
        lt: "Vazonuose augan\u010Di\u0173 pomidor\u0173 tr\u0119\u0161imas u\u017Esimezgus vaisiams"
      },
      reason: {
        en: "Container tip: once the first fruits begin to swell, regular feeding with a potassium-rich organic fertiliser supports fruiting (RHS (UK)). Timing and purpose only. Window is approximate and starts later than first fruit set to stay conservative. UK guidance, adapted for Lithuania.",
        lt: "Patarimas vazonams: kai pradeda augti pirmieji vaisiai, reguliarus tr\u0119\u0161imas kalio turin\u010Dia organine tr\u0105\u0161a padeda der\u0117jimui (RHS (UK)). Tik laikas ir paskirtis. Langas apytikslis, pradedamas v\u0117liau nei u\u017Esimezga vaisiai, laikantis atsargumo. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    },
    {
      id: "tomato.spray.blight",
      taskType: "spraying",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "07-10",
        to: "09-05"
      },
      recurrence: {
        freq: "monthly",
        interval: 12
      },
      title: {
        en: "Late blight prevention check for tomatoes",
        lt: "Pomidor\u0173 maro prevencijos patikra"
      },
      reason: {
        en: "Timing and purpose only: late blight spreads in humid weather at moderate temperatures, and preventive measures come first; a treatment is considered only when there is a risk (LAMMC IKOK guide for greenhouse tomatoes). The LAMMC guide is written for greenhouse crops and gives no calendar, so the window is approximate (humid late summer).",
        lt: "Tik laikas ir paskirtis: pomidor\u0173 maras plinta dr\u0117gnu oru esant vidutinei temperat\u016Brai; pirmiausia taikomos prevencin\u0117s priemon\u0117s, o apdorojimas svarstomas tik esant pavojui (LAMMC IKOK gair\u0117s \u0161iltnami\u0173 pomidorams). LAMMC gair\u0117s skirtos \u0161iltnami\u0173 augalams ir kalendoriaus nenurodo, tod\u0117l langas apytikslis (dr\u0117gna v\u0117lyva vasara)."
      },
      springShiftable: false,
      source: {
        title: "LAMMC, Integruotos kenksming\u0173j\u0173 organizm\u0173 kontrol\u0117s (IKOK) gair\u0117s: Pomidorai \u0161iltnamiuose",
        url: "https://www.lammc.lt/data/public/uploads/2024/03/ikok_gaires_pomidorai.pdf",
        retrieved: "2026-12-29"
      },
      safety: "label-notice"
    },
    {
      id: "tomato.harvest",
      taskType: "harvest",
      appliesTo: {
        varietyGroups: ["*"]
      },
      window: {
        from: "08-01",
        to: "09-30"
      },
      recurrence: {
        freq: "weekly",
        interval: 1
      },
      title: {
        en: "Pick ripe tomatoes",
        lt: "Prinokusi\u0173 pomidor\u0173 skynimas"
      },
      reason: {
        en: "Fruit ripens from mid-summer; pick each tomato fully coloured, checking every few days (RHS (UK)). The plant catalog seed gives July-September; outdoor crops planted in early June ripen later, so the narrower August-September window is used. UK guidance, adapted for Lithuania.",
        lt: "Vaisiai nokti pradeda vidurvasar\u012F; kiekvien\u0105 skinkite visi\u0161kai nusida\u017Eius\u012F, tikrindami kas kelias dienas (RHS (UK)). Augal\u0173 katalogas nurodo liepos-rugs\u0117jo m\u0117n.; lauke bir\u017Eelio prad\u017Eioje pasodinti pomidorai noksta v\u0117liau, tod\u0117l naudojamas siauresnis rugpj\u016B\u010Dio-rugs\u0117jo langas. Brit\u0173 rekomendacija, pritaikyta Lietuvai."
      },
      springShiftable: false,
      source: {
        title: "RHS (UK): How to grow tomatoes",
        url: "https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own",
        retrieved: "2026-12-29"
      },
      safety: null
    }
  ]
};

// agent/src/bridge/care-data.js
var RULE_FILES = [
  apple_default,
  black_currant_default,
  carrot_default,
  cherry_default,
  cucumber_default,
  gooseberry_default,
  pear_default,
  plum_default,
  potato_default,
  raspberry_default,
  red_currant_default,
  strawberry_default,
  tomato_default
];

// agent/src/bridge/bridge-actions.js
var EVERY_SITE = ["*"];
function memoryStorage() {
  const map = /* @__PURE__ */ new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key)
  };
}
function createBridgePage() {
  const state = createDemoState({
    seed: demo_garden_default,
    today: () => todayInAppZone(),
    storage: memoryStorage()
  });
  return createGardenPage({
    state,
    rules: careRuleSetSchema.parse(RULE_FILES),
    varieties: varietiesFileSchema.parse(varieties_default)
  });
}
function buildBridgeActions(page) {
  const facts = page.schemaFacts();
  return [
    {
      // The page's own action has the same name and input, so the network's instructions fit both.
      name: "list_care_rules",
      description: "Look up the care rules in the Garden Care dataset: when each task is done for a fruit tree, berry or vegetable, why, and the source. Use it to answer how or when to care for a species instead of answering from memory; every rule has a source. All filters are optional and combine. Returns ok true with rules, or an empty list with a note when nothing matches: then say no rule exists. Spraying rules carry a label notice; repeat it, and never name a product or dose. Changes nothing and reads nothing about any visitor.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          species: {
            type: "string",
            enum: facts.species,
            description: "Only rules for this species."
          },
          varietyGroup: {
            type: "string",
            enum: facts.varietyGroups,
            description: "Only rules that apply to this variety group (rules for all varieties are included)."
          },
          taskType: {
            type: "string",
            enum: facts.taskTypes,
            description: "Only rules that create this type of task."
          },
          month: {
            type: "integer",
            minimum: 1,
            maximum: 12,
            description: "Only rules whose window includes this month (1 = January)."
          }
        }
      },
      execute: (args) => page.listCareRules(args)
    }
  ];
}
function registerActions(actions) {
  for (const definition of buildBridgeActions(createBridgePage())) actions.register(definition);
}
export {
  EVERY_SITE,
  buildBridgeActions,
  createBridgePage,
  registerActions
};
