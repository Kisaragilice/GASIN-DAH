export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const ok = (res, data = null, message = 'Operation successful', status = 200) =>
  res.status(status).json({
    success: true,
    data,
    message,
    timestamp: new Date().toISOString(),
  });

export const fail = (res, status, code, message, details) =>
  res.status(status).json({
    success: false,
    error: details
      ? { code, message, details }
      : { code, message },
    timestamp: new Date().toISOString(),
  });

export const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export const validate = (schema, input) => {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      'Data input tidak valid',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || '(root)',
        message: issue.message,
      }))
    );
  }
  return result.data;
};

export const parsePagination = (query) => {
  const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
  const offset = Math.max(Number(query.offset) || 0, 0);
  return { limit, offset };
};

export const parseJson = (value, fallback = null) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};

export const safeJson = (value) => {
  try { return JSON.stringify(value); } catch { return '{}'; }
};
