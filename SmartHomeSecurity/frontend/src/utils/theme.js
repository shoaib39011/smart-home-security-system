export function normalizeThemeName(theme) {
  const val = String(theme || 'Light').trim().toLowerCase();
  if (val === 'dark') return 'Dark';
  if (val === 'liquid glass' || val === 'liquid-glass' || val === 'liquid') return 'Liquid Glass';
  return 'Light';
}

export function applyTheme(theme) {
  const normalizedName = normalizeThemeName(theme);
  const attr =
    normalizedName === 'Dark'
      ? 'dark'
      : normalizedName === 'Liquid Glass'
        ? 'liquid-glass'
        : 'light';

  document.documentElement.setAttribute('data-theme', attr);
  try {
    localStorage.setItem('app_theme', normalizedName);
  } catch (_) {}
  return normalizedName;
}

export function initThemeFromStorage() {
  try {
    const cached = localStorage.getItem('app_theme');
    applyTheme(cached || 'Light');
  } catch (_) {
    applyTheme('Light');
  }
}
