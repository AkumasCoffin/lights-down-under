// The games page: two cards, with this device's best scores on them.
import { setUpPage, readBest } from './games-common.js';

setUpPage();

const stars = readBest('street-stars', {});
const total = Object.values(stars).reduce((n, s) => n + s, 0);
if (total) document.getElementById('streetBest').textContent = `Your stars: ${total} of 15`;
const fire = readBest('fire-best', {});
const fireStars = Object.values(fire).reduce((n, t) => n + (t.stars || 0), 0);
if (fireStars) document.getElementById('fireBest').textContent = `Your stars: ${fireStars} of 9`;
const dash = readBest('dash-levels', {});
const dashStars = Object.values(dash).reduce((n, t) => n + (t.stars || 0), 0);
if (dashStars) document.getElementById('dashBest').textContent = `Your stars: ${dashStars} of 18`;
