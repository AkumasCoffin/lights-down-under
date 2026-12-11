// The games page: two cards, with this device's best scores on them.
import { setUpPage, readBest } from './games-common.js';

setUpPage();

const stars = readBest('street-stars', {});
const total = Object.values(stars).reduce((n, s) => n + s, 0);
if (total) document.getElementById('streetBest').textContent = `Your stars: ${total} of 15`;
const dash = readBest('dash-best', 0);
if (dash) document.getElementById('dashBest').textContent = `Your best run: ${dash.toLocaleString('en-AU')}`;
