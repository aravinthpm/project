import { describe, expect, it } from 'vitest';
import { resolveZoneOrder, swapInOrder } from '../../utils/zoneLayout';

const IDS = ['z3', 'z4', 'z5'];

describe('resolveZoneOrder', () => {
  it('falls back to declared order when nothing is saved', () => {
    expect(resolveZoneOrder([], IDS)).toEqual(IDS);
  });

  it('appends zones added after the layout was saved', () => {
    expect(resolveZoneOrder(['z5', 'z3'], IDS)).toEqual(['z5', 'z3', 'z4']);
  });

  it('drops ids that are no longer zones, and duplicates', () => {
    expect(resolveZoneOrder(['z9', 'z4', 'z4'], IDS)).toEqual(['z4', 'z3', 'z5']);
  });
});

describe('swapInOrder', () => {
  it('swaps with the neighbour in each direction', () => {
    expect(swapInOrder(IDS, 'z4', -1)).toEqual(['z4', 'z3', 'z5']);
    expect(swapInOrder(IDS, 'z4', 1)).toEqual(['z3', 'z5', 'z4']);
  });

  it('is a no-op at both edges and for an unknown id', () => {
    expect(swapInOrder(IDS, 'z3', -1)).toEqual(IDS);
    expect(swapInOrder(IDS, 'z5', 1)).toEqual(IDS);
    expect(swapInOrder(IDS, 'nope', 1)).toEqual(IDS);
  });
});
