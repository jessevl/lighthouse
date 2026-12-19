/**
 * @file temp-id.ts
 * @description Ids for rows the app has made but the server has not answered for yet (a queue item added optimistically). PocketBase ids are 15-character strings of lowercase letters and digits, so a `tmp:` prefix can never collide with one. Pure.
 * Used by: stores/media, listen and edition models that must not send a draft row's id to the server.
 */
const PREFIX = 'tmp:';
let counter = 0;

/** A fresh id for a draft row. */
export const nextTempId = (): string => `${PREFIX}${++counter}`;

/** Is this the id of a draft row the server has not confirmed? */
export const isTempId = (id: string): boolean => id.startsWith(PREFIX);
