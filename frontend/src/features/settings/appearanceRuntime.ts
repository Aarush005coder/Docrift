import type { AppearanceSettings } from '../../types/docupolish';

export const THEME_STORAGE_KEY = 'docrift_theme_mode';

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  theme_mode: 'light',
  layout_density: 'comfortable',
  sidebar_collapsed_default: false,
  interface_scale: 100,
  reduced_motion: false,
};

let activeThemeMode: AppearanceSettings['theme_mode'] = 'light';
let systemMediaBound = false;

export function resolveSystemDarkMode(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyDarkClass(themeMode: AppearanceSettings['theme_mode']): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const useDark = themeMode === 'dark' || (themeMode === 'system' && resolveSystemDarkMode());
  root.classList.toggle('dark', useDark);
  root.style.colorScheme = useDark ? 'dark' : 'light';
}

function ensureSystemThemeListener(): void {
  if (systemMediaBound || typeof window === 'undefined' || !window.matchMedia) return;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (activeThemeMode === 'system') {
      applyDarkClass('system');
    }
  };
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(onChange);
  }
  systemMediaBound = true;
}

export function applyAppearanceToDom(settings?: Partial<AppearanceSettings> | null): void {
  if (typeof document === 'undefined') return;
  const merged = { ...DEFAULT_APPEARANCE_SETTINGS, ...(settings || {}) };
  const root = document.documentElement;

  activeThemeMode = merged.theme_mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, merged.theme_mode);
  } catch {
    // ignore storage errors
  }

  ensureSystemThemeListener();
  applyDarkClass(merged.theme_mode);

  root.classList.toggle('reduce-motion', Boolean(merged.reduced_motion));
  root.classList.toggle('layout-compact', merged.layout_density === 'compact');
  root.dataset.layoutDensity = merged.layout_density;
  root.dataset.themeMode = merged.theme_mode;
  root.style.fontSize =
    merged.interface_scale === 90 ? '90%' : merged.interface_scale === 110 ? '110%' : '';
}
