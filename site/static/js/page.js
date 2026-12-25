// Petits outils communs aux trois vues de la page : accueil, partie, résultats.
export const $ = id => document.getElementById(id);
export const formatQ = q => q === "wav" ? "WAV" : "MP3 " + q;
export const icon = (ok, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ok ? "M9 19.500L2 12.500l2.800-2.800L9 13.900 19.200 3.700 22 6.500z" : "M5.500 2.700L12 9.200l6.500-6.500 2.800 2.800L14.800 12l6.500 6.500-2.800 2.800L12 14.800l-6.500 6.500-2.800-2.800L9.200 12 2.700 5.500z"}"/></svg>`;

export function show(view){
  for(const id of ["home", "game", "results"]) $(id).hidden = id !== view;
  scrollTo(0, 0);
  // comme à l'ouverture d'une page : le lecteur d'écran repart du titre
  const title = $(view).querySelector("h1");
  title.tabIndex = -1; title.focus({ preventScroll: true });
}
