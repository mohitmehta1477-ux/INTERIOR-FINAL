export function normalizeEmployeePhone(value) {
  return value.replace(/[\s-]/g, '');
}

export function isValidEmployeePhone(value) {
  return /^\+?[0-9]{10,13}$/.test(value);
}