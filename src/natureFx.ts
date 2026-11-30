import * as THREE from 'three';
import { setFoliageSeason } from './treeKit';
import { setMeadowSeason } from './grass';

/**
 * Nature workstream: the season/time-of-day state every nature system reads, and small ambient life
 * effects (insects, fireflies, falling leaves, fish rings).
 */

export type NatureSeason = 'spring' | 'summer' | 'autumn' | 'rain' | 'winter';
export type NatureTimeOfDay = 'morning' | 'afternoon' | 'sunset' | 'dusk';

export const natureState = {
  preset: 'summer' as NatureSeason,
  tod: 'afternoon' as NatureTimeOfDay,
  snow: 0,
  autumn: 0,
  spring: 0
};

/** Called by main.ts whenever the weather preset or time of day changes. */
export function applyNatureSeason(preset: string, snow: number, autumn: number, spring: number, tod: string): void {
  natureState.preset = preset as NatureSeason;
  natureState.tod = tod as NatureTimeOfDay;
  natureState.snow = snow;
  natureState.autumn = autumn;
  natureState.spring = spring;
  setFoliageSeason(snow, autumn, spring);
  setMeadowSeason(snow, autumn, spring);
}

export class NatureFx {
  constructor(private scene: THREE.Scene) {}

  public update(_dt: number, _elapsed: number, _player: THREE.Vector3): void {
    void this.scene;
  }
}
