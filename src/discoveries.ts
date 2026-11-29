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
    x: 330,
    z: -900,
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
    x: 542,
    z: -720,
    radius: 40,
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

  constructor() {
    this.spots = DISCOVERY_SPOTS.map((spot) => ({ ...spot }));
    this.validSpotIds = new Set(this.spots.map((spot) => spot.id));
    this.discoveredIds = this.loadFromStorage();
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
