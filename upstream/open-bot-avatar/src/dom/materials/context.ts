import { requestFrame } from '../clock.ts';
import { invalidateMaterialCache } from '../paint.ts';

/** One lazily acquired WebGL2 context per finish. Only explicit lifecycle events retry a failed acquisition. */
export function materialContext<T>(
  size: number,
  antialias: boolean,
  initialize: (canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, signal: AbortSignal) => T | null | Promise<T | null>,
  warn: (error: unknown) => void,
) {
  let surface: { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext } | undefined;
  let attempted = false;
  let pending: AbortController | undefined;
  let lifetime: AbortController | undefined;
  let renderer: T | null = null;
  const listeners = new Set<(ready: boolean) => void>();

  function publish(next: T | null) {
    if (renderer === next) return;
    renderer = next;
    invalidateMaterialCache();
    requestFrame();
    for (const listener of listeners) listener(next !== null);
  }

  function retry() {
    if (renderer || pending || surface?.gl.isContextLost()) return;
    attempted = true;
    const attempt = new AbortController();
    pending = attempt;
    const finish = (next: T | null) => {
      if (pending !== attempt) return;
      pending = undefined;
      if (!attempt.signal.aborted && !surface?.gl.isContextLost()) {
        lifetime = next ? attempt : undefined;
        publish(next);
      }
    };
    const fail = (error: unknown) => {
      if (pending !== attempt) return;
      finish(null);
      warn(error);
    };
    try {
      if (!surface) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const gl = canvas.getContext('webgl2', { alpha: true, antialias, premultipliedAlpha: true, preserveDrawingBuffer: false });
        if (!gl) { finish(null); return; }
        surface = { canvas, gl };
        // 丢失期间可能切色或切换模式。用同一上下文重建，并使旧的异步链接结果失效。
        canvas.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          pending?.abort();
          pending = undefined;
          lifetime?.abort();
          lifetime = undefined;
          publish(null);
        });
        canvas.addEventListener('webglcontextrestored', retry);
      }
      const result = initialize(surface.canvas, surface.gl, attempt.signal);
      if (result instanceof Promise) void result.then(finish, fail);
      else finish(result);
    } catch (error) { fail(error); }
  }

  function current() {
    if (!attempted) retry();
    return renderer;
  }

  function subscribe(listener: (ready: boolean) => void) {
    current();
    listeners.add(listener);
    listener(renderer !== null);
    return () => { listeners.delete(listener); };
  }

  return { current, subscribe, retry };
}
