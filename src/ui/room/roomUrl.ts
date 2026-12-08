import { BASE_URL, pathFor, toHref } from '../router';

/** The full join link for a room number (what the QR code opens): `<origin><BASE_URL>r/<n>`. */
export function roomUrl(room: string, origin = window.location.origin): string {
  return `${origin}${toHref(pathFor({ name: 'room', room, display: false }), BASE_URL)}`;
}
