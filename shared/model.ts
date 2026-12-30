import outline from "./paris.json";

/** Contour de Paris (bois compris), en [lng, lat]. */
export const PARIS = outline as [number, number][];

export const CATEGORIES = {
  sport: "Sport",
  balade: "Balade",
  manger: "Manger et boire",
  jeux: "Jeux",
  musique: "Musique",
  culture: "Culture",
  autre: "Autre",
} as const;
export type Category = keyof typeof CATEGORIES;

export const LIMITS = { title: 70, description: 1000, privateInfo: 500, message: 300, reason: 500, places: 100, hours: 24 };

export type Status = "pending" | "accepted" | "refused";
export type User = { id: string; name: string; is_admin?: boolean };

/** "request" : quelqu'un veut venir. Les autres sont de simples nouvelles. */
export type Notice = { id: string; kind: "request" | "news"; flame_id: string; text: string; seen: boolean; created_at: number };
export type Report = { id: string; reporter: string; name: string; flame_id: string; flame_title: string; reason: string };

export type Flame = {
  id: string;
  title: string;
  category: Category;
  description: string;
  lng: number;
  lat: number;
  starts_at: number;
  ends_at: number;
  places: number;
  host: string;
  taken: number;
  is_host: boolean;
  my_status: Status | null;
  /** Demandes en attente ; toujours 0 si on n'organise pas. */
  pending: number;
};

export type JoinRequest = { user_id: string; name: string; message: string; status: Status };

export type FlameDetail = Flame & {
  /** null tant qu'on n'est ni organisateur ni accepté. */
  private_info: string | null;
  participants: string[] | null;
  requests: JoinRequest[] | null;
};

export type FlameInput = {
  title: string;
  category: Category;
  description: string;
  private_info: string;
  lng: number;
  lat: number;
  starts_at: number;
  ends_at: number;
  places: number;
};

export function inParis(lng: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = PARIS.length - 1; i < PARIS.length; j = i++) {
    const [xi, yi] = PARIS[i];
    const [xj, yj] = PARIS[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
