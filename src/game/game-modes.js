/**
 * Separate Selectable Game Modes, Tank Class Loadouts, Battlefield Themes, and Local Career Profile.
 * Keeps Core Classic / Free-Roam clean while enabling full Goal-5 "Full Craze" gameplay in dedicated modes.
 */

export const TANK_CLASSES = [
  {
    id: 0,
    key: 'scout',
    name: 'T-84 VIPER',
    role: 'SCOUT',
    badge: 'FAST // RAPID FIRE',
    maxHealth: 85,
    damage: 20,
    reloadSec: 0.19,
    speedMul: 1.18,
    boostMul: 1.16,
    accelMul: 1.24,
    turnMul: 1.22,
    desc: 'High mobility flanks, rapid 88mm autoloader & agile tracks (85 HP).'
  },
  {
    id: 1,
    key: 'brawler',
    name: 'T-84 TITAN',
    role: 'BRAWLER',
    badge: 'BALANCED // STD',
    maxHealth: 100,
    damage: 25,
    reloadSec: 0.25,
    speedMul: 1.0,
    boostMul: 1.0,
    accelMul: 1.0,
    turnMul: 1.0,
    desc: 'All-round main battle tank with steady armor and APCR firepower (100 HP).'
  },
  {
    id: 2,
    key: 'destroyer',
    name: 'KV-99 IRONCLAD',
    role: 'DESTROYER',
    badge: 'HEAVY // 40 DMG',
    maxHealth: 140,
    damage: 40,
    reloadSec: 0.40,
    speedMul: 0.88,
    boostMul: 0.92,
    accelMul: 0.90,
    turnMul: 0.86,
    desc: 'Heavy composite armor and devastating kinetic shells (140 HP).'
  }
];

export const ARENA_THEMES = [
  {
    id: 'alpha',
    name: 'COMBAT ZONE ALPHA',
    sub: 'Clear Daylight · High-Visibility Highway & Compound',
    tag: 'DAYLIGHT',
    badge: 'LIVE MAP 01'
  },
  {
    id: 'nightfall',
    name: 'REFINERY NIGHTFALL',
    sub: 'Floodlit Dusk/Night Operations · Glowing Armor & Tracers',
    tag: 'NIGHT OPS',
    badge: 'LIVE MAP 02'
  }
];

export const GAME_MODES = {
  // ---- SOLO MODES ----
  solo_free_roam: {
    id: 'solo_free_roam',
    category: 'solo',
    name: 'FREE ROAM + PATROL',
    shortTag: 'CLASSIC SANDBOX',
    desc: 'Clean tactical driving, physics testbed & outer Grassland Patrol waves.',
    isCraze: false,
    hasMatchTimer: false,
    isTeamMode: false,
    blitzBots: false,
    durationSec: 0,
    killTarget: 0
  },
  solo_wave_craze: {
    id: 'solo_wave_craze',
    category: 'solo',
    name: 'WAVE SURVIVAL (CRAZE)',
    shortTag: 'ARCADE SURVIVAL',
    desc: 'Escalating enemy + Boss waves, Radar, Power-Ups, Explosive Barrels & Killstreaks!',
    isCraze: true,
    hasMatchTimer: false,
    isTeamMode: false,
    blitzBots: false,
    durationSec: 0,
    killTarget: 0
  },
  solo_blitz: {
    id: 'solo_blitz',
    category: 'solo',
    name: '12-TANK ARENA BLITZ',
    shortTag: 'TIMED BOTS FFA',
    desc: '3:00 high-octane Deathmatch vs 11 smart AI tanks, Power-Ups & Victory Podium!',
    isCraze: true,
    hasMatchTimer: true,
    isTeamMode: false,
    blitzBots: true,
    durationSec: 180,
    killTarget: 20
  },

  // ---- MULTIPLAYER P2P MODES ----
  mp_classic_ffa: {
    id: 'mp_classic_ffa',
    category: 'multiplayer',
    name: 'CLASSIC SKIRMISH (FFA)',
    shortTag: 'CLASSIC P2P',
    desc: 'Up to 12 players live P2P battle with realistic collisions, liveries & chat.',
    isCraze: false,
    hasMatchTimer: false,
    isTeamMode: false,
    blitzBots: false,
    durationSec: 0,
    killTarget: 0
  },
  mp_arcade_craze: {
    id: 'mp_arcade_craze',
    category: 'multiplayer',
    name: 'ARCADE CRAZE (TIMED FFA)',
    shortTag: 'FULL CRAZE P2P',
    desc: '3:00 or 20-Kill showdown with Radar, Power-Ups, Barrels, Killstreaks & MVP Podium!',
    isCraze: true,
    hasMatchTimer: true,
    isTeamMode: false,
    blitzBots: false,
    durationSec: 180,
    killTarget: 20
  },
  mp_tdm: {
    id: 'mp_tdm',
    category: 'multiplayer',
    name: 'TEAM DEATHMATCH (6v6)',
    shortTag: 'RED VS BLUE',
    desc: 'Crimson Red vs Cobalt Blue squad warfare — first team to 30 Kills or 3:00 wins!',
    isCraze: true,
    hasMatchTimer: true,
    isTeamMode: true,
    blitzBots: false,
    durationSec: 180,
    killTarget: 30
  }
};

export function getTankClassById(classId) {
  return TANK_CLASSES.find(c => c.id === Number(classId)) || TANK_CLASSES[1];
}

export function getModeDef(modeId) {
  return GAME_MODES[modeId] || GAME_MODES.solo_free_roam;
}

const CAREER_KEY = 'ww_tanks_career_v1';

export class CareerTracker {
  constructor() {
    this.stats = this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(localStorage.getItem(CAREER_KEY) || '{}');
      return {
        kills: Number(raw.kills) || 0,
        deaths: Number(raw.deaths) || 0,
        wins: Number(raw.wins) || 0,
        matches: Number(raw.matches) || 0,
        bestStreak: Number(raw.bestStreak) || 0,
        bestWave: Number(raw.bestWave) || 1,
        shotsFired: Number(raw.shotsFired) || 0,
        shotsHit: Number(raw.shotsHit) || 0
      };
    } catch {
      return { kills: 0, deaths: 0, wins: 0, matches: 0, bestStreak: 0, bestWave: 1, shotsFired: 0, shotsHit: 0 };
    }
  }

  _save() {
    try {
      localStorage.setItem(CAREER_KEY, JSON.stringify(this.stats));
    } catch {}
  }

  recordShot() {
    this.stats.shotsFired++;
    this._save();
  }

  recordHit() {
    this.stats.shotsHit++;
    this._save();
  }

  recordKill(streak = 1) {
    this.stats.kills++;
    if (streak > this.stats.bestStreak) this.stats.bestStreak = streak;
    this._save();
  }

  recordDeath() {
    this.stats.deaths++;
    this._save();
  }

  recordWave(wave) {
    if (wave > this.stats.bestWave) {
      this.stats.bestWave = wave;
      this._save();
    }
  }

  recordMatchEnd(didWin = false) {
    this.stats.matches++;
    if (didWin) this.stats.wins++;
    this._save();
  }

  getAccuracyPct() {
    if (!this.stats.shotsFired) return 0;
    return Math.min(100, Math.round((this.stats.shotsHit / this.stats.shotsFired) * 100));
  }
}
