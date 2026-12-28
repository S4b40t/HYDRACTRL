const adapters = new Map();
export function registerLibrary(id, adapter) {
  adapters.set(id, adapter);
}
export function adapterFor(meta) {
  return adapters.get(meta?.bank?.biotech?.library);
}
export function validateExecution(meta) {
  try {
    adapterFor(meta)?.validate(meta);
    return null;
  } catch (error) {
    return error.message;
  }
}
