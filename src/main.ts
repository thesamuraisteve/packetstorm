import { SoundFX } from './audio';
import { GameEngine } from './engine';
import { NetworkRenderer } from './renderer';
import { loadFromStorage, saveToStorage } from './storage';
import { UIController } from './ui';

function boot(): void {
  const canvas = document.getElementById('network-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #network-canvas element');
  }

  const saved = loadFromStorage(window.localStorage);
  const sound = new SoundFX(saved?.muted ?? false);

  let ui: UIController | null = null;
  const engine = new GameEngine({
    onAudio: (ev) => sound.play(ev),
    onToast: (msg, tone) => ui?.showToast(msg, tone),
  });

  if (saved) {
    engine.loadSave(saved);
  }

  const renderer = new NetworkRenderer(canvas);
  ui = new UIController(engine, renderer, sound, canvas);

  if (saved) {
    ui.showToast('Restored saved SOC operations.', 'info');
  } else {
    ui.showToast('Garage MSP online! Click red threats to zap or press 1-5 to deploy defenses.', 'info');
  }

  const onResize = (): void => renderer.resize();
  window.addEventListener('resize', onResize);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(onResize);
    ro.observe(canvas);
  }

  // Auto-save every 15 seconds & on unload
  window.setInterval(() => {
    saveToStorage(window.localStorage, engine.state, sound.isMuted());
  }, 15_000);
  window.addEventListener('beforeunload', () => {
    saveToStorage(window.localStorage, engine.state, sound.isMuted());
  });

  let lastTs = performance.now();
  const frame = (ts: number): void => {
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    engine.step(dt);
    renderer.render(engine, ui!.interaction);
    ui!.updateHud(ts);
    window.requestAnimationFrame(frame);
  };
  window.requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
