import { renderGlass } from '../glass/renderer.ts';
import type { CanvasMaterial } from './material.ts';

export { subscribeGlassReady as subscribeReady } from '../glass/renderer.ts';

/** Opt-in glass finish with on-demand WebGL initialization. */
export const glass: CanvasMaterial = {
  id: 'glass',
  margin: 3,
  render: (...args) => renderGlass(...args),
};
