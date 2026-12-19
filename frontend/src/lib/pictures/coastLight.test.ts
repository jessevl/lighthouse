/**
 * @file coastLight.test.ts
 * @description The coast's light follows the edition and the clock; its special days follow the date and the hemisphere.
 */
import { describe, expect, it } from 'vitest';
import { coastDay, coastLight, coastPhase } from './coastLight';

const at = (month: number, day: number, hour = 12) => new Date(2026, month, day, hour);

describe('coastPhase', () => {
  it('draws an evening edition in evening light, and in night light late and early', () => {
    expect(coastPhase('evening', 9)).toBe('evening');
    expect(coastPhase('evening', 17.5)).toBe('evening');
    expect(coastPhase('evening', 21.9)).toBe('evening');
    expect(coastPhase('evening', 22)).toBe('night');
    expect(coastPhase('evening', 3)).toBe('night');
    expect(coastPhase('evening', 5)).toBe('evening');
  });

  it('lets morning and weekend editions follow the clock', () => {
    expect(coastPhase('morning', 8)).toBe('morning');
    expect(coastPhase('morning', 13)).toBe('day');
    expect(coastPhase('weekend', 19)).toBe('evening');
    expect(coastPhase(undefined, 23)).toBe('night');
  });
});

describe('coastDay', () => {
  it('knows New Year\'s Eve in both hemispheres', () => {
    expect(coastDay(at(11, 31), 'Europe/Amsterdam')).toBe('newyear');
    expect(coastDay(at(11, 31), 'Australia/Sydney')).toBe('newyear');
  });

  it('knows the first of winter and midwinter in the north', () => {
    expect(coastDay(at(11, 1), 'Europe/Amsterdam')).toBe('firstsnow');
    expect(coastDay(at(11, 20), 'Europe/Amsterdam')).toBe('midwinter');
    expect(coastDay(at(11, 21), 'Europe/Amsterdam')).toBe('midwinter');
    expect(coastDay(at(11, 22), 'Europe/Amsterdam')).toBe('midwinter');
    expect(coastDay(at(11, 19), 'Europe/Amsterdam')).toBe('none');
    expect(coastDay(at(11, 23), 'Europe/Amsterdam')).toBe('none');
  });

  it('turns winter half a year in the south', () => {
    expect(coastDay(at(5, 1), 'Pacific/Auckland')).toBe('firstsnow');
    expect(coastDay(at(5, 21), 'Pacific/Auckland')).toBe('midwinter');
    expect(coastDay(at(11, 21), 'Pacific/Auckland')).toBe('none');
    expect(coastDay(at(5, 21), 'Europe/Amsterdam')).toBe('none');
  });
});

describe('coastLight', () => {
  it('joins the phase and the day', () => {
    expect(coastLight('evening', at(11, 31, 23), 'Europe/Amsterdam')).toEqual({ phase: 'night', day: 'newyear' });
    expect(coastLight('morning', at(9, 30, 10), 'Europe/Amsterdam')).toEqual({ phase: 'morning', day: 'none' });
  });
});
