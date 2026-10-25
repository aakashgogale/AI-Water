export class ApiError extends Error {
  constructor(message, status = null, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function handleApiError(error) {
  if (error.response) {
    const status = error.response.status;
    const data = error.response.data;
    const message = data?.message || data?.error || `Request failed (${status})`;
    return new ApiError(message, status, data);
  } else if (error.request) {
    return new ApiError('Unable to reach restaurant servers. Please check your network.', 0);
  }
  return new ApiError(error.message || 'An unexpected error occurred.');
}

