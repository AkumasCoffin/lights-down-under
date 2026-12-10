// The Santa Tracker button in the lights map's header (beside Discord). The tracker itself is /santa.
// While Santa is actually flying, the button says so and gets a little live dot.
import { buildJourney } from './santa-route.js';

export function santaLink(now = new Date()) {
  const btn = document.getElementById('santaBtn');
  if (!btn) return;
  const j = buildJourney(now.getFullYear());
  const flying = now >= j.takeoff && now < j.landing;
  btn.classList.toggle('is-live', flying);
  const label = flying ? 'Santa is flying!' : 'Santa Tracker & Countdown';
  btn.querySelector('.near-me-label').textContent = label;
  btn.title = label;
  btn.setAttribute('aria-label', flying ? 'Santa is flying now: open the Santa Tracker' : 'Santa Tracker and Countdown');
}
