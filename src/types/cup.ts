export type CupCategory =
  | 'V60'
  | 'Japanese Filter'
  | 'Moka Pot'
  | 'Vietnam Drip'
  | 'Espresso/Milk'
  | 'Cafe Visit'
  | 'Lainnya';

export type RoastLevel = '' | 'Light' | 'Medium-Light' | 'Medium' | 'Medium-Dark' | 'Dark';

export type Temperature = 'hot' | 'iced';

export interface Cup {
  id: string;
  brewed_at: number;
  local_date: string; // YYYY-MM-DD
  name: string;
  category: CupCategory;
  roast: RoastLevel;
  temperature: Temperature;
  caffeine_mg: number;
  image_file_id: string;
  dose_g: number | null;
  water_g: number | null;
  grinder: string;
  clicks: string;
  water_temp_c: number | null;
  brew_time_sec: number | null;
  notes: string;
  created_at: number;
  updated_at: number;
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PingStatus {
  status: 'pong';
  method: 'GET' | 'POST';
  sheetReady: boolean;
  folderReady: boolean;
  timestamp: string;
}

export interface MonthCacheEntry {
  monthKey: string; // YYYY-MM
  cups: Cup[];
  updatedAt: number;
}

export type ThemePreference = 'system' | 'light' | 'dark';
