export type Track = {
  id: string;
  name: string;
  artists: string[];
  album: string;
  artwork: string | null;
  durationMs: number;
  isrc: string | null;
};

export type Playlist = {
  id: string;
  name: string;
  image: string | null;
  owner: string;
  total: number | null;
};

export type AppleSong = {
  id: string;
  name: string;
  artist: string;
  album: string;
  artwork: string | null;
  durationMs: number;
  via: "isrc" | "search";
};

export type MatchState = "pending" | "matched" | "missing";
