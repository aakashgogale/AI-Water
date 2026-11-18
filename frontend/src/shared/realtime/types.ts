import { z } from 'zod';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WebSocketMessagePayload<T = any> {
  type: string;
  seq?: number;
  replay?: boolean;
  data: T;
}

export const WSEventTypeSchema = z.enum([
  'order.created',
  'order.status_changed',
  'payment.submitted',
  'payment.approved',
  'payment.rejected',
  'staff.called',
  'staff_call.updated',
  'group.started',
  'group.updated',
  'group.cart_updated',
  'group.order_placed',
  'group.kicked',
  'group.closed',
  'pong',
]);

export type WSEventType = z.infer<typeof WSEventTypeSchema>;

export interface RealtimeClient {
  connect(): Promise<void>;
  subscribe(handler: (event: WebSocketMessagePayload) => void): () => void;
  onStatusChange(handler: (status: ConnectionStatus) => void): () => void;
  send(message: any): void;
  close(): void;
  getStatus(): ConnectionStatus;
}

// SSE Event Zod Schemas for boundary safety
export const SSEMessageStartSchema = z.object({
  message_id: z.string(),
});

export const SSEMessageDeltaSchema = z.object({
  text: z.string(),
});

export const SSEToolStatusSchema = z.object({
  tool: z.string().optional(),
  status: z.string().optional(),
  label: z.string(),
});

export const SSEUICartSchema = z.object({
  items: z.array(z.any()).optional(),
  total_paise: z.number().optional(),
  subtotal_paise: z.number().optional(),
  discount_paise: z.number().optional(),
  tax_paise: z.number().optional(),
}).passthrough();

export const SSEUIPaymentCardSchema = z.object({
  order_id: z.string(),
  upi_id: z.string(),
  total_rupees: z.union([z.string(), z.number()]),
});

export const SSEUIOrderSchema = z.object({
  order_id: z.string(),
  order_status: z.string(),
  total_rupees: z.union([z.string(), z.number()]),
});

export const SSEMessageEndSchema = z.object({
  message_id: z.string().optional(),
  status: z.string().optional(),
});

export const SSEErrorSchema = z.object({
  error: z.string(),
});
