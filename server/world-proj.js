// Projekce mapy „Svět“: Millerova válcová, oříznutá na 76° s. š. – 56° j. š., šev v Beringově průlivu.
const RAD = Math.PI / 180;
const millerY = (lat) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD));
const Y_N = millerY(76), Y_S = millerY(-56);

export const LON0 = -169; // zeměpisná délka levého okraje mapy
export const MASK_W = 720;
export const MASK_H = Math.round((MASK_W * (Y_N - Y_S)) / (2 * Math.PI));
/** Poměr šířky a výšky mapy */
export const WORLD_ASPECT = (2 * Math.PI) / (Y_N - Y_S);

/** Zeměpisná šířka (°) pro řádek masky (může být neceločíselný) */
export const maskLat = (row) => {
  const y = Y_N - (row / MASK_H) * (Y_N - Y_S);
  return (2.5 * Math.atan(Math.exp(0.8 * y)) - 0.625 * Math.PI) / RAD;
};

/** Zeměpisné souřadnice → poměrné souřadnice mapy (0–1) */
export const lonLatToUV = (lon, lat) => [((((lon - LON0) % 360) + 360) % 360) / 360, (Y_N - millerY(lat)) / (Y_N - Y_S)];
