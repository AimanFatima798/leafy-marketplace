export function sendSuccess(response, data, status = 200, meta) {
  return response.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}

export function sendError(response, { code, message, details, requestId }, status) {
  return response.status(status).json({
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      requestId,
    },
  });
}
