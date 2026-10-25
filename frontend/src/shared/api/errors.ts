export interface ApiErrorPayload {
  detail?: string | Array<{ loc: (string | number)[]; msg: string; type: string }>;
  message?: string;
  code?: string;
  retry_after?: number;
}

export class ApiError extends Error {
  public status: number;
  public payload?: ApiErrorPayload;
  public isNetworkError: boolean;
  public retryAfter?: number;

  constructor(status: number, message: string, payload?: ApiErrorPayload, isNetwork = false, retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
    this.isNetworkError = isNetwork;
    this.retryAfter = retryAfter;
  }

  get userFriendlyMessage(): string {
    if (this.status === 401) {
      return 'Your dining session has expired or is invalid. Please rescan the QR code on your table.';
    }
    if (this.status === 429) {
      const waitText = this.retryAfter ? ` Please wait ${this.retryAfter}s before retrying.` : ' Please wait a moment before trying again.';
      return `Too many requests.${waitText}`;
    }
    if (this.payload?.detail) {
      if (typeof this.payload.detail === 'string') {
        return this.payload.detail;
      }
      if (Array.isArray(this.payload.detail) && this.payload.detail.length > 0) {
        return this.payload.detail.map((d) => d.msg).join(', ');
      }
    }
    if (this.isNetworkError) {
      return 'Network connection error. Please check your connection and retry.';
    }
    return this.message || 'An unexpected error occurred. Please try again.';
  }
}
