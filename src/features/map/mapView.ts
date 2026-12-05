/**
 * Opening view of the map tab, shared with the tile preloader (tilePreload.ts), which fetches the
 * tiles of that view from the home screen. Leaflet-free: imported by eager screens.
 */

/** Zoom the map tab opens at. */
export const MAP_TAB_ZOOM = 14;
/** CSS px hidden by the bottom sheet: the two cheapest stations. */
export const SHEET_INSET = 150;
/** CSS px hidden by the station sheet (pin tapped). */
export const STATION_SHEET_INSET = 300;
