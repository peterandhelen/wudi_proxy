const paths = {
  logout:'<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m6-13 5 5-5 5M9 12h12"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  star:'<path d="m12 2 3.1 6.3 7 1-5 5 .9 7L12 18l-6 3.3 1-7-5-5 7-1Z"/>',
  link:'<path d="m10 13.5 4-4m-5 1L6 13a4.3 4.3 0 0 0 6 6l3-3m0-2.5 3-3A4.3 4.3 0 0 0 12 4l-3 3"/>',
  history:'<path d="M3 4v6h6M3 10a9 9 0 1 1 .7 6M12 7v5l3 2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  moon:'<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1m0-14-1 1M6 18l-1 1"/>',
  settings:'<path d="m10 2-.7 2.2-2 .9-2.3-.6-2 3.6 1.7 1.8v4.2L3 16l2 3.5 2.3-.6 2 .9L10 22h4l.7-2.2 2-.9 2.3.6 2-3.5-1.7-1.9V9.9L21 8l-2-3.5-2.3.6-2-.9L14 2Z"/><circle cx="12" cy="12" r="3.4"/>',
  refresh:'<path d="M20.5 10a8.5 8.5 0 0 0-15-3L3 10m0-6v6h6m-5.5 4a8.5 8.5 0 0 0 15 3l2.5-3m0 6v-6h-6"/>',
  down:'<path d="m6 9 6 6 6-6"/>', left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',
  globe:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M2.5 12h19"/>',
  layers:'<path d="m2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5"/>',
  search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  sort:'<path d="M8 19V4L4 8m12-4v15l4-4"/>',
  x:'<path d="m6 6 12 12M6 18 18 6"/>',check:'<path d="m4 12 5 5L20 6"/>',
  server:'<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.1M7 17.5h.1" stroke-width="2.6"/>',
  activity:'<path d="M2 12h4l4-9 4 18 4-9h4"/>',
  bolt:'<path d="M14 2 4 14h7l-1 8 10-12h-7Z"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M15 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h1"/>',
  download:'<path d="M12 2v13m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4"/>'
};
export function icon(name) {
  return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" fill="none">${paths[name]}</svg>`;
}
