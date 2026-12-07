import type { Context } from 'grammy';
import type { SessionRef } from '../core/services/sessionService';
import type { UserRow } from '../core/types';

export type AppContext = Context & {
  appUser?: UserRow;
  appSession?: SessionRef | null;
};
