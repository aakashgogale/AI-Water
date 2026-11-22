import { panelFetch } from '@/modules/restaurant/api/client';

const ADMIN = { noMock: true, admin: true };
const send = (path, method, body) => panelFetch(path, { ...ADMIN, method, body });

/** Support desk: tickets, internal notes per restaurant and read-only "view as restaurant" sessions. */
export const adminSupport = {
  summary: () => panelFetch('/v1/admin/support/summary', ADMIN),
  tickets: (query) => panelFetch('/v1/admin/support/tickets', { ...ADMIN, query }),
  ticket: (id) => panelFetch(`/v1/admin/support/tickets/${id}`, ADMIN),
  reply: (id, body, internal) => send(`/v1/admin/support/tickets/${id}/messages`, 'POST', { body, internal }),
  update: (id, body) => send(`/v1/admin/support/tickets/${id}`, 'PATCH', body),
  admins: () => panelFetch('/v1/admin/support/admins', ADMIN),

  notes: (cafeId) => panelFetch(`/v1/admin/support/notes/${cafeId}`, ADMIN),
  addNote: (cafeId, body, pinned) => send(`/v1/admin/support/notes/${cafeId}`, 'POST', { body, pinned }),
  editNote: (noteId, body) => send(`/v1/admin/support/notes/note/${noteId}`, 'PATCH', body),
  deleteNote: (noteId) => send(`/v1/admin/support/notes/note/${noteId}`, 'DELETE'),

  startViewAs: (cafe_id, reason, ticket_id, mode = 'manage') => send('/v1/admin/support/view-as', 'POST', { cafe_id, reason, ticket_id, mode }),
  viewAsSessions: (cafe_id) => panelFetch('/v1/admin/support/view-as-sessions', { ...ADMIN, query: { cafe_id } }),
  endViewAs: (id) => send(`/v1/admin/support/view-as-sessions/${id}/end`, 'POST'),
};

/** Opens the restaurant panel in a new tab, signed in (that tab only) with the read-only support session. */
export function openPanelAs(panelSession) {
  const json = JSON.stringify(panelSession);
  const encoded = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_');
  window.open(`/restaurant/view-as#${encoded}`, '_blank', 'noopener');
}
