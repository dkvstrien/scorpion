import { DAIRY_BARN_CENTER, FARM_YARD_CENTER, REAL_SPOTS, SEBALD_PIER } from './terrain';

export type DiscoveryCategory = 'village' | 'farm' | 'lake' | 'nature';

export interface DiscoverySpot {
  id: string;
  title: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  category: DiscoveryCategory;
}

const STORAGE_KEY = 'scorpion_discoveries_v1';
const SECRETS_STORAGE_KEY = 'scorpion_secrets_v1';

/** Number of collectible garden gnomes hidden in village gardens (see src/easterEggs.ts). */
export const GNOME_COUNT = 8;

/**
 * Hidden Easter eggs ("secrets"). Unlike landmarks they never show on the minimap and are only found when their
 * condition is met (time of day, season, vehicle, or simply looking at them). src/easterEggs.ts owns the 3D side.
 */
export interface SecretDef {
  id: string;
  title: string;
  /** Shown in the journal once found. */
  subtitle: string;
  /** Riddle-like clue shown while still undiscovered. */
  hint: string;
  icon: string;
}

export const SECRET_DEFS: SecretDef[] = [
  {
    id: 'wolpertinger',
    title: 'The Wolpertinger',
    subtitle: 'Horned, winged, fanged: the mythical Bavarian rabbit really does come out at blue hour',
    hint: 'At blue hour, keep an eye on the woodland edge west of Wimpasing…',
    icon: '🐇'
  },
  {
    id: 'golden_mass',
    title: 'The Golden Maß',
    subtitle: 'A gleaming golden beer stein, left on an Ammerland rooftop after a very good evening',
    hint: 'Something glints gold on the rooftops of Ammerland. Look up!',
    icon: '🍺'
  },
  {
    id: 'gnomes',
    title: 'Gartenzwerg Collection',
    subtitle: 'Garden gnomes keeping watch in village gardens across the Ostufer',
    hint: 'Little red hats peek out of gardens in every village…',
    icon: '🧙'
  },
  {
    id: 'bottle',
    title: 'Message in a Bottle',
    subtitle: '“Whoever finds this: watch the sun go down from the lake shore tonight. Servus!”',
    hint: 'Walk the Ammerland shoreline. Something bobs where the waves end…',
    icon: '🍾'
  },
  {
    id: 'storks',
    title: 'Storks on the Chimney',
    subtitle: 'A pair of white storks clattering their bills on a Münsing chimney, one circling overhead',
    hint: 'Above the Münsing rooftops, someone has built a very big nest…',
    icon: '🪺'
  },
  {
    id: 'cat',
    title: 'Sunbathing Cat',
    subtitle: 'A ginger cat curled up asleep on a warm stone wall. Do not disturb.',
    hint: 'On a dry day, a warm stone wall near Wimpasing has a sleepy guest…',
    icon: '🐈'
  },
  {
    id: 'balloon',
    title: 'Evening Balloon',
    subtitle: 'A white-and-blue hot-air balloon drifting over Starnberger See on a summer evening',
    hint: 'Summer, sunset or blue hour: look west over the lake…',
    icon: '🎈'
  },
  {
    id: 'paraglider',
    title: 'Paraglider over the Hills',
    subtitle: 'A paraglider riding the thermals towards the Alps',
    hint: 'On a clear day, look up above the southern hills, Alps-side…',
    icon: '🪂'
  },
  {
    id: 'pretzel',
    title: 'Maibaum Brezn',
    subtitle: 'A giant pretzel crowns the very top of the Münsing Maibaum',
    hint: 'Look up. Way, way up. Right to the top of the Maibaum…',
    icon: '🥨'
  },
  {
    id: 'toy_scorpion',
    title: 'Tiny Scorpion',
    subtitle: 'A toy telehandler parked in a sandbox. Someone has big plans.',
    hint: 'A very small telehandler is parked in a sandbox in Ried…',
    icon: '🧸'
  },
  {
    id: 'lake_monster',
    title: 'Something in the Lake?',
    subtitle: 'Ripples, humps, a head… then nothing. Nobody will believe you.',
    hint: 'Take the boat far out onto open water, and keep watching the surface…',
    icon: '🌊'
  },
  {
    id: 'moo',
    title: 'Cow Chorus',
    subtitle: 'Honk near a herd and the cows will happily answer back',
    hint: 'Sound your horn (or bike bell) next to a herd of cows…',
    icon: '🐄'
  },
  {
    id: 'panorama',
    title: 'Best Bench in the Valley',
    subtitle: 'A lone bench on a high meadow: the lake on one side, the Alps on the other',
    hint: 'Somewhere on the highest meadows, someone put a bench with the best view…',
    icon: '🪑'
  },
  {
    id: 'swans',
    title: 'Swan Family',
    subtitle: 'Two swans and their grey cygnets on their evening paddle',
    hint: 'Glide quietly along the shore below Schloss Ammerland…',
    icon: '🦢'
  },
  {
    id: 'brotzeit',
    title: 'Forgotten Brotzeit',
    subtitle: 'Pretzels, radish, Weißwürste and two bottles of Helles on a checked blanket. Whose is it?',
    hint: 'Someone left their picnic in the woods south of Weipertshausen…',
    icon: '🥨'
  },
  {
    id: 'fireflies',
    title: 'Glühwürmchen',
    subtitle: 'Fireflies dancing over the Lüßbach meadow on a summer night',
    hint: 'Summer, blue hour: follow the Lüßbach brook north out of Münsing…',
    icon: '✨'
  }
];

const DISCOVERY_SPOTS: DiscoverySpot[] = [
  {
    id: 'home_farm',
    title: 'Wimpasing Home Farm',
    subtitle: 'Bavarian timber farmstead & working gravel courtyard',
    x: FARM_YARD_CENTER.x,
    z: FARM_YARD_CENTER.z,
    radius: 42,
    category: 'farm'
  },
  {
    id: 'dairy_barn',
    title: 'Drive-Through Dairy Barn',
    subtitle: '60-meter timber freestall barn with sunlit feed alley',
    x: DAIRY_BARN_CENTER.x,
    z: DAIRY_BARN_CENTER.z,
    radius: 48,
    category: 'farm'
  },
  {
    id: 'muensing_church',
    title: 'St. Mariä Himmelfahrt',
    subtitle: 'Baroque village parish church & sunlit churchyard',
    x: REAL_SPOTS.muensingChurch.x,
    z: REAL_SPOTS.muensingChurch.z,
    radius: 48,
    category: 'village'
  },
  {
    id: 'zum_altwirt',
    title: 'Gasthaus Zum Altwirt',
    subtitle: 'Chestnut-shaded Biergarten & Münsing Maibaum',
    x: REAL_SPOTS.muensingAltwirt.x,
    z: REAL_SPOTS.muensingAltwirt.z,
    radius: 52,
    category: 'village'
  },
  {
    id: 'edeka_market',
    title: 'EDEKA Bauernmarkt',
    subtitle: 'Bustling local farmers market on Höhenrainer Straße',
    x: REAL_SPOTS.edeka.x,
    z: REAL_SPOTS.edeka.z,
    radius: 50,
    category: 'village'
  },
  {
    id: 'ried_coop',
    title: 'Lagerhaus Ried Co-op',
    subtitle: 'Regional grain & farm supply depot',
    x: REAL_SPOTS.ried.x,
    z: REAL_SPOTS.ried.z,
    radius: 52,
    category: 'farm'
  },
  {
    id: 'schloss_ammerland',
    title: 'Schloss Ammerland',
    subtitle: '1685 lakeside Baroque palace with twin copper onion domes',
    x: REAL_SPOTS.schlossAmmerland.x,
    z: REAL_SPOTS.schlossAmmerland.z,
    radius: 62,
    category: 'lake'
  },
  {
    id: 'sebald_pier',
    title: 'Fischerei Sebald Pier',
    subtitle: '58-meter weathered oak jetty stretching into Starnberger See',
    x: SEBALD_PIER.westX + 20,
    z: SEBALD_PIER.z,
    radius: 52,
    category: 'lake'
  },
  {
    id: 'starnberger_see_open',
    title: 'Starnberger See Open Water',
    subtitle: 'Cruising the alpine emerald lake with views of the Alps',
    x: SEBALD_PIER.westX - 110,
    z: SEBALD_PIER.z,
    radius: 135,
    category: 'lake'
  },
  {
    id: 'weipertshausen_fountain',
    title: 'Weipertshausen Dorfbrunnen',
    subtitle: 'Carved limestone village fountain & quiet timber hamlet',
    x: 484,
    z: -1181,
    radius: 46,
    category: 'village'
  },
  {
    id: 'sheep_meadow',
    title: 'Ried Alpine Sheep Meadow',
    subtitle: 'Rolling green hillside pasture grazed by Bavarian sheep',
    x: -160,
    z: 620,
    radius: 65,
    category: 'nature'
  },
  {
    id: 'deer_forest_glade',
    title: 'Weipertshausen Woodland Glade',
    subtitle: 'Quiet spruce & oak canopy home to shy woodland roe deer',
    x: 140,
    z: -860,
    radius: 95,
    category: 'nature'
  },
  {
    id: 'old_farmstead',
    title: 'Old Gravel Pit Farmstead',
    subtitle: 'Abandoned brick demolition yard waiting for heavy machinery',
    x: 165,
    z: 622,
    radius: 58,
    category: 'farm'
  },
  {
    id: 'hofladen_stand',
    title: 'Bavarian Hofladen Farm Stand',
    subtitle: 'Self-service timber honesty stand stocked with fresh eggs & honey',
    x: 612,
    z: -714,
    radius: 42,
    category: 'farm'
  }
];

/**
 * Tracks discovered Bavarian landmarks across the valley and persists progress in localStorage.
 */
export class BavarianDiscoveryTracker {
  public readonly spots: DiscoverySpot[];
  public discoveredIds: Set<string>;
  private readonly validSpotIds: Set<string>;
  public readonly secrets: SecretDef[] = SECRET_DEFS;
  public secretIds = new Set<string>();
  public gnomeIds = new Set<number>();

  constructor() {
    this.spots = DISCOVERY_SPOTS.map((spot) => ({ ...spot }));
    this.validSpotIds = new Set(this.spots.map((spot) => spot.id));
    this.discoveredIds = this.loadFromStorage();
    this.loadSecrets();
  }

  // ---- Secrets (Easter eggs) ----

  /** Marks a secret as found. Returns true only the first time. */
  public markSecret(id: string): boolean {
    if (this.secretIds.has(id) || !SECRET_DEFS.some((s) => s.id === id)) return false;
    this.secretIds.add(id);
    this.saveSecrets();
    return true;
  }

  /** Marks one garden gnome as collected (also unlocks the gnome journal entry). Returns true if new. */
  public markGnome(index: number): boolean {
    if (index < 0 || index >= GNOME_COUNT || this.gnomeIds.has(index)) return false;
    this.gnomeIds.add(index);
    this.secretIds.add('gnomes');
    this.saveSecrets();
    return true;
  }

  public isSecretFound(id: string): boolean {
    return this.secretIds.has(id);
  }

  public getSecretCount(): { found: number; total: number; gnomes: number; gnomeTotal: number } {
    return { found: this.secretIds.size, total: SECRET_DEFS.length, gnomes: this.gnomeIds.size, gnomeTotal: GNOME_COUNT };
  }

  public resetSecrets(): void {
    this.secretIds.clear();
    this.gnomeIds.clear();
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(SECRETS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  private loadSecrets(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(SECRETS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { ids?: unknown; gnomes?: unknown };
      if (Array.isArray(parsed.ids)) {
        for (const id of parsed.ids) {
          if (typeof id === 'string' && SECRET_DEFS.some((s) => s.id === id)) this.secretIds.add(id);
        }
      }
      if (Array.isArray(parsed.gnomes)) {
        for (const g of parsed.gnomes) {
          if (typeof g === 'number' && g >= 0 && g < GNOME_COUNT) this.gnomeIds.add(g);
        }
      }
    } catch {
      // ignore corrupt storage
    }
  }

  private saveSecrets(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          SECRETS_STORAGE_KEY,
          JSON.stringify({ ids: Array.from(this.secretIds), gnomes: Array.from(this.gnomeIds) })
        );
      }
    } catch {
      // ignore
    }
  }

  /**
   * Checks whether the player's current world XZ position enters any undiscovered landmark radius.
   * Returns the newly discovered spot once and persists progress to localStorage.
   */
  public checkPosition(x: number, z: number): DiscoverySpot | null {
    for (const spot of this.spots) {
      if (this.discoveredIds.has(spot.id)) {
        continue;
      }
      const dx = x - spot.x;
      const dz = z - spot.z;
      if (dx * dx + dz * dz <= spot.radius * spot.radius) {
        this.discoveredIds.add(spot.id);
        this.saveToStorage();
        return spot;
      }
    }
    return null;
  }

  /**
   * Returns the count of discovered landmarks out of the total available spots.
   */
  public getCount(): { found: number; total: number } {
    return {
      found: this.discoveredIds.size,
      total: this.spots.length
    };
  }

  /**
   * Returns true if the given landmark ID has already been discovered.
   */
  public isDiscovered(id: string): boolean {
    return this.discoveredIds.has(id);
  }

  /**
   * Clears all discovered landmarks in memory and removes the persisted localStorage entry.
   */
  public resetAll(): void {
    this.discoveredIds.clear();
    this.resetSecrets();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures in restricted or non-browser contexts.
    }
  }

  private loadFromStorage(): Set<string> {
    try {
      if (typeof localStorage === 'undefined') {
        return new Set<string>();
      }
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return new Set<string>();
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return new Set<string>();
      }
      const validIds = parsed.filter(
        (id): id is string => typeof id === 'string' && this.validSpotIds.has(id)
      );
      return new Set<string>(validIds);
    } catch {
      return new Set<string>();
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.discoveredIds)));
      }
    } catch {
      // Ignore storage quota or security errors.
    }
  }
}
