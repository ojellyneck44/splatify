// Imported first by app.js: on the new domain, takes in what the old one handed over before anything reads saved data;
// on the old domain, holds the app back while the page leaves for the new one (js/move.js).
import { moveHome } from './move.js?v=1';
if (await moveHome()) await new Promise(() => {});
