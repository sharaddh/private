(function () {
  var theme = localStorage.getItem('theme');
  var isDark =
    theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  if (isDark) {
    document.documentElement.classList.add('dark');
  } else if (theme === 'light') {
    document.documentElement.classList.remove('dark');
  }
  var icon = isDark ? '/favicon-dark.svg' : '/favicon-light.svg';
  document.getElementById('favicon').href = icon;
  document.getElementById('apple-icon').href = icon;
})();
