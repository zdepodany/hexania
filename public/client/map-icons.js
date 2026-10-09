import { BUILDINGS, SITES } from '/shared/rules.js';

// Vlastní barevné ikony budov a míst místo emoji (32×32, tmavý obrys jako kurzory, ať jsou čitelné i malé).
// Klíčem je emoji z rules.js: `Renderer.icon` je kreslí na mapu a `iconHTML` do tooltipů a nápovědy.
const O = "stroke='#141821' stroke-width='1.6' stroke-linejoin='round'";
const SVG = {
  city: `<path d='M13 26V9.5l3.5-6.5 3.5 6.5V26z' fill='#c9d1dc' ${O}/><path d='M13 9.5h7' ${O}/><path d='M16.5 3l-3.5 6.5h7z' fill='#3f6fae' ${O}/><rect x='15.3' y='12' width='2.4' height='3' rx='.5' fill='#2a3446'/>`
    + `<path d='M4 28V17.5l5.5-5.5 5.5 5.5V28z' fill='#f2e3c6' ${O}/><path d='M2.6 18.6l6.9-7.4 6.9 7.4' fill='none' stroke='#141821' stroke-width='4.2' stroke-linecap='round' stroke-linejoin='round'/><path d='M2.6 18.6l6.9-7.4 6.9 7.4' fill='none' stroke='#d9553b' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/><path d='M8 28v-4.6h3V28' fill='#7a4a28' ${O}/>`
    + `<path d='M18 28v-8.5l5-5 5 5V28z' fill='#f2e3c6' ${O}/><path d='M16.8 20.6l6.2-6.6 6.2 6.6' fill='none' stroke='#141821' stroke-width='4.2' stroke-linecap='round' stroke-linejoin='round'/><path d='M16.8 20.6l6.2-6.6 6.2 6.6' fill='none' stroke='#e8843a' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/><rect x='21.6' y='22' width='2.8' height='2.8' rx='.4' fill='#5d8fc9' stroke='#141821' stroke-width='1.1'/>`
    + `<path d='M2 28.2h28' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`,
  mine: `<path d='M1.5 26C3 14.5 8.5 6.5 16 6.5S29 14.5 30.5 26z' fill='#9a8f86' ${O}/><path d='M6.5 15.5c2-4 5-6.5 8.5-7' stroke='#c2b8ae' stroke-width='1.4' fill='none' stroke-linecap='round'/>`
    + `<path d='M10.5 26v-9a5.5 5.5 0 0 1 11 0v9z' fill='#231d1a' ${O}/>`
    + `<path d='M10 26V15.5M22 26V15.5' stroke='#141821' stroke-width='3.8' stroke-linecap='round'/><path d='M10 26V15.5M22 26V15.5' stroke='#a8703c' stroke-width='2' stroke-linecap='round'/><path d='M8 14.5h16' stroke='#141821' stroke-width='4' stroke-linecap='round'/><path d='M8 14.5h16' stroke='#c58a4a' stroke-width='2.2' stroke-linecap='round'/>`
    + `<circle cx='16' cy='19.6' r='2.9' fill='#f3c26b' ${O}/><path d='M14.405 19.310000000000002a1.74 1.74 0 0 1 1.45 -1.45' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/><circle cx='12.8' cy='23.2' r='3.1' fill='#f3c26b' ${O}/><path d='M11.095 22.89a1.86 1.86 0 0 1 1.55 -1.55' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/><circle cx='19.2' cy='23.2' r='3.1' fill='#f3c26b' ${O}/><path d='M17.494999999999997 22.89a1.86 1.86 0 0 1 1.55 -1.55' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/><circle cx='9.6' cy='27' r='3.2' fill='#f3c26b' ${O}/><path d='M7.84 26.68a1.92 1.92 0 0 1 1.60 -1.60' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/><circle cx='16' cy='27' r='3.3' fill='#f3c26b' ${O}/><path d='M14.185 26.67a1.98 1.98 0 0 1 1.65 -1.65' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/><circle cx='22.4' cy='27' r='3.2' fill='#f3c26b' ${O}/><path d='M20.639999999999997 26.68a1.92 1.92 0 0 1 1.60 -1.60' stroke='#fff3d0' stroke-width='1.1' fill='none' stroke-linecap='round'/>`,
  shrine: `<path d='M9 29V11.5M23 29V11.5' stroke='#141821' stroke-width='4.6' stroke-linecap='round'/><path d='M9 29V11.5M23 29V11.5' stroke='#d9443a' stroke-width='2.6' stroke-linecap='round'/>`
    + `<rect x='5' y='14.2' width='22' height='3.4' rx='.6' fill='#d9443a' ${O}/>`
    + `<path d='M2.5 6.2Q16 10 29.5 6.2l-1.2 4.2Q16 13 3.7 10.4z' fill='#2c2630' ${O}/><path d='M6 10.8h20v2.6H6z' fill='#d9443a' ${O}/>`
    + `<rect x='14.3' y='13' width='3.4' height='4.2' rx='.4' fill='#f3c26b' stroke='#141821' stroke-width='1.2'/>`
    + `<path d='M6.5 29h5M20.5 29h5' stroke='#141821' stroke-width='2.4' stroke-linecap='round'/>`,
  fort: `<path d='M3 28V9h2V6.5h2.2V9h1.3V6.5h2.2V9H12v19z' fill='#c9c2b8' ${O}/><path d='M20 28V9h2V6.5h2.2V9h1.3V6.5h2.2V9H29v19z' fill='#c9c2b8' ${O}/>`
    + `<path d='M12 28V14.5h1.8v-2.2h2v2.2h1.4v-2.2h2v2.2H20V28z' fill='#a9a197' ${O}/>`
    + `<path d='M13.2 28v-5.2a2.8 2.8 0 0 1 5.6 0V28z' fill='#6b4426' ${O}/>`
    + `<path d='M6.3 13.5v3M23.3 13.5v3' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`
    + `<path d='M7.5 9V2.2' stroke='#141821' stroke-width='1.4' stroke-linecap='round'/><path d='M8 2.4l5 1.7-5 1.7z' fill='#e5484d' stroke='#141821' stroke-width='1.1' stroke-linejoin='round'/>`
    + `<path d='M2 28.2h28' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`,
  port: `<path d='M2 26.5q3.5-2.4 7 0t7 0 7 0 7 0V30H2z' fill='#4f8fc9' ${O}/>`
    + `<circle cx='16' cy='5.6' r='2.8' fill='none' stroke='#141821' stroke-width='4'/><circle cx='16' cy='5.6' r='2.8' fill='none' stroke='#e5a13a' stroke-width='2'/>`
    + `<path d='M16 8.6v16.4M10.5 12.2h11' stroke='#141821' stroke-width='4.6' stroke-linecap='round'/><path d='M16 8.6v16.4M10.5 12.2h11' stroke='#7f93a8' stroke-width='2.6' stroke-linecap='round'/>`
    + `<path d='M6 16.5q0 8.3 10 8.5 10-.2 10-8.5' fill='none' stroke='#141821' stroke-width='4.6' stroke-linecap='round'/><path d='M6 16.5q0 8.3 10 8.5 10-.2 10-8.5' fill='none' stroke='#7f93a8' stroke-width='2.6' stroke-linecap='round'/>`
    + `<path d='M3.6 18.6L6 15.2l2.6 3.2zM28.4 18.6L26 15.2l-2.6 3.2z' fill='#7f93a8' ${O}/>`,
  factory: `<circle cx='24.5' cy='4.6' r='2.6' fill='#d5dbe3' ${O}/><circle cx='20.6' cy='3.4' r='1.8' fill='#d5dbe3' ${O}/><circle cx='28' cy='7.4' r='1.6' fill='#d5dbe3' ${O}/>`
    + `<path d='M22 28V8.5h5V28z' fill='#8a8f99' ${O}/><path d='M22 11h5' stroke='#c94a35' stroke-width='1.6'/>`
    + `<path d='M3 28V15.5l5.5-4v4l5.5-4v4l5.5-4V28z' fill='#c4613f' ${O}/><path d='M19.5 28V14H23v14' fill='#c4613f' ${O}/>`
    + `<rect x='5.2' y='19.5' width='3.4' height='3.4' rx='.4' fill='#ffd36b' stroke='#141821' stroke-width='1.1'/><rect x='10.7' y='19.5' width='3.4' height='3.4' rx='.4' fill='#ffd36b' stroke='#141821' stroke-width='1.1'/><rect x='16.2' y='19.5' width='3.4' height='3.4' rx='.4' fill='#ffd36b' stroke='#141821' stroke-width='1.1'/>`
    + `<path d='M2 28.2h28' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`,
  silo: `<path d='M6 28V15.5h20V28z' fill='#9aa3ad' ${O}/><path d='M6 15.5l3-3h14l3 3z' fill='#6c7580' ${O}/>`
    + `<path d='M16 2.5l3.4 6.4V20h-6.8V8.9z' fill='#e8ecf1' ${O}/><path d='M12.6 20l-3 4.6h3.4zM19.4 20l3 4.6H19z' fill='#e5484d' ${O}/><circle cx='16' cy='12.6' r='1.7' fill='#4f8fc9' stroke='#141821' stroke-width='1.1'/>`
    + `<path d='M16 2.5l3.4 6.4h-6.8z' fill='#e5484d' ${O}/><path d='M2 28.2h28' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`,
  nuke: `<circle cx='16' cy='16' r='13.8' fill='#f3c26b' ${O}/><path d='M14.05 12.62L10.70 6.82A10.6 10.6 0 0 1 21.30 6.82L17.95 12.62A3.9 3.9 0 0 0 14.05 12.62ZM19.90 16.00L26.60 16.00A10.6 10.6 0 0 1 21.30 25.18L17.95 19.38A3.9 3.9 0 0 0 19.90 16.00ZM14.05 19.38L10.70 25.18A10.6 10.6 0 0 1 5.40 16.00L12.10 16.00A3.9 3.9 0 0 0 14.05 19.38Z' fill='#2a2420' stroke='#141821' stroke-width='1' stroke-linejoin='round'/><circle cx='16' cy='16' r='2.6' fill='#2a2420' stroke='#141821' stroke-width='1'/>`,
  pass: `<path d='M1.5 28L10 7l6.5 13L22 10l8.5 18z' fill='#8f8781' ${O}/>`
    + `<path d='M6.8 15L10 7l3.4 7-1.8-1-1.6 1.6-1.4-1.4z' fill='#f4f6f9' ${O}/><path d='M19.4 15L22 10l2.8 5.4-1.6-.8-1.3 1.2-1.2-1.2z' fill='#f4f6f9' ${O}/>`
    + `<path d='M15.8 28c-.4-2.2 1.4-3 1-5s-1.6-2-.8-3.4' fill='none' stroke='#141821' stroke-width='5.6' stroke-linecap='round'/><path d='M15.8 28c-.4-2.2 1.4-3 1-5s-1.6-2-.8-3.4' fill='none' stroke='#f0d49a' stroke-width='3.4' stroke-linecap='round'/>`
    + `<path d='M2 28.2h28' stroke='#141821' stroke-width='1.8' stroke-linecap='round'/>`,
  crown: `<path d='M4 24.5L2.6 10.5l7 5.5L16 6l6.4 10 7-5.5-1.4 14z' fill='#f3c26b' ${O}/><path d='M4 24.5h24v3.4H4z' fill='#e5a13a' ${O}/>`
    + `<circle cx='2.6' cy='10' r='1.8' fill='#f3c26b' ${O}/><circle cx='16' cy='5.2' r='2' fill='#f3c26b' ${O}/><circle cx='29.4' cy='10' r='1.8' fill='#f3c26b' ${O}/>`
    + `<circle cx='16' cy='18.5' r='2.4' fill='#e5484d' stroke='#141821' stroke-width='1.2'/><circle cx='9.6' cy='20.4' r='1.6' fill='#4f8fc9' stroke='#141821' stroke-width='1.1'/><circle cx='22.4' cy='20.4' r='1.6' fill='#4f8fc9' stroke='#141821' stroke-width='1.1'/>`,
  swords: `<path d='M28 3l-1 4.8L14.6 20.2l-2.8-2.8L24.2 5z' fill='#e3e9f0' ${O}/><path d='M4 3l1 4.8 12.4 12.4 2.8-2.8L7.8 5z' fill='#e3e9f0' ${O}/>`
    + `<path d='M8.4 15.6l7 7M23.6 15.6l-7 7' stroke='#141821' stroke-width='4.4' stroke-linecap='round'/><path d='M8.4 15.6l7 7M23.6 15.6l-7 7' stroke='#e5a13a' stroke-width='2.4' stroke-linecap='round'/>`
    + `<path d='M11.2 20.8 5.4 26.6M20.8 20.8l5.8 5.8' stroke='#141821' stroke-width='4.2' stroke-linecap='round'/><path d='M11.2 20.8 5.4 26.6M20.8 20.8l5.8 5.8' stroke='#8a5a32' stroke-width='2.2' stroke-linecap='round'/>`
    + `<circle cx='4.6' cy='27.4' r='2.2' fill='#e5a13a' ${O}/><circle cx='27.4' cy='27.4' r='2.2' fill='#e5a13a' ${O}/>`,
  slow: `<path d='M2.5 27.5h23a3.5 3.5 0 0 0 3.5-3.5V14a2.3 2.3 0 0 0-4.6 0v8.4H5.5a3 3 0 0 0-3 3z' fill='#b9c98a' ${O}/>`
    + `<path d='M25.4 12.6 23.6 6.8M28.4 12.6l1.2-5.8' stroke='#141821' stroke-width='1.6' stroke-linecap='round'/><circle cx='23.4' cy='6.4' r='1.5' fill='#141821'/><circle cx='29.7' cy='6.4' r='1.5' fill='#141821'/>`
    + `<circle cx='14' cy='16.5' r='8.6' fill='#d9a35b' ${O}/><path d='M14 16.5a2.2 2.2 0 1 1 2.2 2.2 4.6 4.6 0 1 1-4.6-4.6' fill='none' stroke='#7a4a28' stroke-width='1.6' stroke-linecap='round'/>`,
  clash: `<polygon points='18.8,1.8 20.2,9.8 28.1,7.9 23.4,14.5 30.2,18.8 22.2,20.2 24.1,28.1 17.5,23.4 13.2,30.2 11.8,22.2 3.9,24.1 8.6,17.5 1.8,13.2 9.8,11.8 7.9,3.9 14.5,8.6' fill='#ff6b3d' ${O}/><polygon points='16.0,7.5 17.7,11.8 22.0,10.0 20.2,14.3 24.5,16.0 20.2,17.7 22.0,22.0 17.7,20.2 16.0,24.5 14.3,20.2 10.0,22.0 11.8,17.7 7.5,16.0 11.8,14.3 10.0,10.0 14.3,11.8' fill='#ffd36b' stroke='#141821' stroke-width='1.1' stroke-linejoin='round'/>`,
  lock: `<path d='M10 14.5V10a6 6 0 0 1 12 0v4.5' fill='none' stroke='#141821' stroke-width='5' stroke-linecap='round'/><path d='M10 14.5V10a6 6 0 0 1 12 0v4.5' fill='none' stroke='#aab4c0' stroke-width='2.8' stroke-linecap='round'/>`
    + `<rect x='5.5' y='13.5' width='21' height='16' rx='3' fill='#f3c26b' ${O}/><circle cx='16' cy='20' r='2.4' fill='#141821'/><path d='M16 21v4' stroke='#141821' stroke-width='2.4' stroke-linecap='round'/>`,
};
const KEYS = {
  city: BUILDINGS.city.icon, fort: BUILDINGS.fort.icon, silo: BUILDINGS.silo.icon, port: BUILDINGS.port.icon, factory: BUILDINGS.factory.icon,
  mine: SITES.mine.icon, shrine: SITES.shrine.icon, pass: SITES.pass.icon, crown: '👑',
  // jen pro texty na mapě (Renderer.iconText)
  swords: '⚔', nuke: 'nuke', slow: '🐌', clash: '💥', lock: '🔒',
};
const URLS = new Map(Object.entries(SVG).map(([k, body]) => [KEYS[k],
  'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>${body}</svg>`)]));

/** emoji -> načítaný obrázek; dokud není `complete`, ikona se na mapu nekreslí */
export const MAP_ICONS = new Map([...URLS].map(([k, url]) => {
  const img = new Image();
  img.src = url;
  return [k, img];
}));

/** Ikona do HTML: vlastní SVG, nebo původní emoji, pokud pro něj ikonu nemáme */
export const iconHTML = (emoji) => URLS.has(emoji) ? `<img class="mi" src="${URLS.get(emoji)}" alt="">` : emoji;
