-- WaveMatch's lasting records. The fast, short-lived things (the iPhone's check-ins, the song it
-- should play next, play/pause) stay in Redis; this holds what should still be here next month.
--
-- Everyone is an "account": a Spotify sign-in or a guest. The id is the same one the rest of
-- WaveMatch uses (lib/who.ts currentUser().id), so nothing else has to change.
-- Only WaveMatch's server reaches these tables, with the service role key, so row level security
-- is on with no policies: nothing can be read with the public key.

create table accounts (
  id text primary key,
  kind text not null check (kind in ('spotify', 'guest')),
  display_name text,
  country text,
  guest_code char(4),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create unique index accounts_guest_code on accounts (guest_code) where guest_code is not null;

-- Every song WaveMatch sent to Apple Music, newest first. Also what "Played Here" shows, so a
-- guest's history follows their code to another device.
create table plays (
  id bigint generated always as identity primary key,
  account_id text not null references accounts (id) on delete cascade,
  played_at timestamptz not null default now(),
  title text not null,
  artist text not null,
  album text,
  artwork text,
  duration_ms integer,
  spotify_id text,
  apple_id text,
  -- How it was chosen: searched, Spotify's own pick, Similar Songs, or the queue.
  source text not null default 'search'
);
create index plays_recent on plays (account_id, played_at desc);

-- The iPhones (and other devices) that have run the WaveMatch Sync shortcut.
create table devices (
  account_id text not null references accounts (id) on delete cascade,
  name text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (account_id, name)
);

-- What someone changed in WaveMatch and expects to find again: one row each.
create table settings (
  account_id text primary key references accounts (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table accounts enable row level security;
alter table plays enable row level security;
alter table devices enable row level security;
alter table settings enable row level security;
