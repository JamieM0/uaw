/* Which values are followed under the lanes of the timeline. */
import { studio } from './state.js';
import { defaultTracks, isNumber } from './time-axis.js';
import { token } from './parts.js';

/* A number that changes often is plotted. Anything else is a row of its states. */
export const plotted = (series) => isNumber(series) && series.points.length > 6;
const LEAST = 6;
let room = 0;
/* How many pixels the timeline has left under its lanes. */
export const setRoom = (pixels) => (room = pixels);
/* The tracks someone chose, or as many of the most telling ones as there is room for. */
export const tracksOf = (model) =>
  studio.tracks ??
  defaultTracks(model, (ranked) => {
    let left = room;
    const over = ranked.findIndex((series) => {
      left -= token(plotted(series) ? '--chart' : '--track') + 1;
      return left < 0;
    });
    return Math.max(LEAST, over < 0 ? ranked.length : over);
  });
