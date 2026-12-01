export function resolveThemeMode(telegramColorScheme, systemPrefersDark = false) {
  if (telegramColorScheme === 'dark' || telegramColorScheme === 'light') {
    return telegramColorScheme;
  }
  return systemPrefersDark ? 'dark' : 'light';
}

export function getThemeChromeColors(mode) {
  if (mode === 'dark') {
    return {
      background: '#000000',
      header: '#000000',
      bottomBar: '#000000',
    };
  }

  return {
    background: '#EDF2EF',
    header: '#F2F2F7',
    bottomBar: '#EDF2EF',
  };
}
