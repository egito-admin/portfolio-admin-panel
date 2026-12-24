/**
 * The private Realtime channels: "cvs" for the CV library, "cv:<id>" for each CV, and "posts"
 * for everything else, and "post:<game>" for each game. The database speaks on the first
 * three. Every open panel is on "posts", so who's there is who's online. On a CV's own channel
 * and on a game's, the editors say who has it open and where their cursors are.
 *
 * Everything on the page that listens to a channel shares one, and it's kept a moment after
 * the last one leaves, so going from a CV to another and back doesn't join again.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase.ts';

/** This tab. The same person with two tabs open is two. */
export const TAB = crypto.randomUUID().slice(0, 13);

export interface Listener {
  onMessage: (event: string, payload: Record<string, unknown>) => void;
  /** The channel is up, now or again after a lost connection. Anything could have been missed before it. */
  onUp?: () => void;
  /** The other tabs that are here, with who each one is. */
  onPeers?: (peers: Map<string, string>) => void;
}

export interface Seat {
  send: (event: string, payload: Record<string, unknown>) => void;
  isUp: () => boolean;
  /** Shows this person as here to the others, or nobody (null). */
  show: (user: string | null) => void;
  leave: () => void;
}

const KEEP = 3000;

class Room {
  readonly listeners = new Set<Listener>();
  up = false;
  peers = new Map<string, string>();
  leaving: ReturnType<typeof setTimeout> | undefined;
  private channel: RealtimeChannel | null = null;
  private user: string | null = null;
  private readonly topic: string;

  constructor(topic: string, before: Promise<unknown>) {
    this.topic = topic;
    // The client gives back a channel that's still closing instead of a new one.
    before.then(() => this.join());
  }

  private join() {
    const social = this.topic !== 'cvs';
    this.channel = supabase.channel(this.topic, { config: { private: true, broadcast: { self: false }, presence: { key: TAB, enabled: social } } });
    this.channel.on('broadcast', { event: '*' }, ({ event, payload }) => this.listeners.forEach((listener) => listener.onMessage(event, payload ?? {})));
    if (social) {
      this.channel.on('presence', { event: 'sync' }, () => {
        const state = this.channel!.presenceState<{ user: string }>();
        this.peers = new Map(Object.entries(state).flatMap(([tab, [first]]) => (tab === TAB || !first ? [] : [[tab, first.user]])));
        this.listeners.forEach((listener) => listener.onPeers?.(this.peers));
      });
    }
    this.channel.subscribe((status) => {
      this.up = status === 'SUBSCRIBED';
      if (!this.up) {
        // Nobody can tell who's here without it.
        this.peers = new Map();
        return this.listeners.forEach((listener) => listener.onPeers?.(this.peers));
      }
      if (this.user) this.channel!.track({ user: this.user });
      this.listeners.forEach((listener) => listener.onUp?.());
    });
  }

  /** Shows this person as here, from now on and again after every reconnection, until it's null. */
  show(user: string | null) {
    if (this.user === user) return;
    this.user = user;
    if (this.up) void (user ? this.channel!.track({ user }) : this.channel!.untrack());
  }

  send(event: string, payload: Record<string, unknown>) {
    // With the channel down it would go out as a web request each time. A cursor isn't worth one.
    if (this.up) this.channel!.send({ type: 'broadcast', event, payload });
  }

  close(): Promise<unknown> {
    return this.channel ? supabase.removeChannel(this.channel) : Promise.resolve();
  }
}

const rooms = new Map<string, Room>();
const closing = new Map<string, Promise<unknown>>();

/** Listens to a channel. With `user`, the others there see that person as here. */
export function enter(topic: string, listener: Listener, user?: string): Seat {
  let room = rooms.get(topic);
  if (!room) rooms.set(topic, (room = new Room(topic, closing.get(topic) ?? Promise.resolve())));
  const here = room;
  clearTimeout(here.leaving);
  here.listeners.add(listener);
  if (user) here.show(user);
  if (here.up) {
    listener.onUp?.();
    listener.onPeers?.(here.peers);
  }
  return {
    send: (event, payload) => here.send(event, payload),
    isUp: () => here.up,
    show: (person) => here.show(person),
    leave: () => {
      here.listeners.delete(listener);
      if (here.listeners.size) return;
      here.leaving = setTimeout(() => {
        rooms.delete(topic);
        closing.set(topic, here.close().finally(() => closing.delete(topic)));
      }, KEEP);
    },
  };
}
