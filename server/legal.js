// The privacy policy and terms of use, rendered into the shared page layout by routes/pages.js.
// Keep these in step with what the code actually does: if a feature starts collecting something
// new, or sends data to a new service, update the privacy policy in the same change.
import { config } from './config.js';

export const LEGAL_UPDATED = '11 December 2026';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** "email contact@…" as a link, or the Discord when no address is set. */
function mailLink(address) {
  return address
    ? `email <a href="mailto:${esc(address)}">${esc(address)}</a>`
    : 'message us on <a href="https://discord.forcequit.xyz" rel="noopener">our Discord</a>';
}
const contact = () => mailLink(config.contactEmail);
const legal = () => mailLink(config.legalEmail || config.contactEmail);

/** The map tile service, named from its URL so the policy stays right if TILE_URL changes. */
function tileProvider() {
  const host = (() => { try { return new URL(config.tiles.url.replace(/\{[^}]+\}/g, 'x')).hostname; } catch { return ''; } })();
  if (host.endsWith('openstreetmap.org')) return '<a href="https://osmfoundation.org/wiki/Privacy_Policy" rel="noopener">OpenStreetMap</a>';
  if (host.endsWith('stadiamaps.com')) return '<a href="https://stadiamaps.com/privacy-policy/" rel="noopener">Stadia Maps</a>';
  return esc(host || 'our map tile provider');
}

export function privacyBody() {
  return `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Map</a></nav>
    <article class="legal">
    <h1>Privacy policy</h1>
    <p class="lede">Lights Down Under is run by Forcequit. You can use the map without an account, and we collect as little as we can. This page explains what we keep, why, and how to have it removed.</p>
    <p class="legal-updated">Last updated ${LEGAL_UPDATED}</p>

    <h2 id="short">The short version</h2>
    <ul>
      <li>Browsing the map, rating displays and saying you’ve been don’t need an account, your name or your email.</li>
      <li>We never store your IP address. We keep a scrambled version of it (a keyed hash) to stop spam and repeat voting.</li>
      <li>If you add a display, its address and photo are shown publicly once a moderator approves it. Your email, if you give one, is never shown.</li>
      <li>We don’t sell data, show ads or use tracking or analytics services.</li>
    </ul>

    <h2 id="collect">What we collect</h2>
    <h3>When you browse the map</h3>
    <p>The first time you rate a display or say you’ve been, your browser gets one cookie, <code>ldu_voter</code>. It holds a random code so we can recognise your browser and stop one person voting many times. We only store a hash of the code, which can’t be turned back into it. The cookie lasts about 13 months.</p>
    <p>We count how many people open each display, and how many arrive by scanning its yard sign. To avoid counting you twice, we hold a hash of your IP address in memory for the day; only the daily totals are saved.</p>
    <p>Your lights trail is saved in your own browser (local storage) and is never sent to us unless you share its link.</p>
    <h3>When you use Near me</h3>
    <p>Your browser asks before sharing your location. It’s used in your browser to move the map and to order your trail, and isn’t sent to us or stored.</p>
    <h3>When you search</h3>
    <p>What you type in the search box is sent to our server, which looks it up with <a href="https://osmfoundation.org/wiki/Privacy_Policy" rel="noopener">OpenStreetMap’s Nominatim</a> service. Nominatim sees the search, but not who made it. We keep a cache of search results, without any record of who searched.</p>
    <h3>When you rate a display, say you’ve been or report a problem</h3>
    <p>We store the stars, visit or report with the hash of your cookie and a hash of your IP address, and the time. Reports can include a note you write. We use the hashes to stop repeat votes and spam, and to look into abuse.</p>
    <h3>When you add a display</h3>
    <ul>
      <li><strong>Shown publicly once approved:</strong> the display name, address, map location, photo, hours, dates, description and any other details you fill in.</li>
      <li><strong>Never shown:</strong> whether you said it’s your house, your email address if you give one, and a hash of your IP address.</li>
    </ul>
    <p>We remove the hidden information photos carry, including the GPS location and camera details, before storing them.</p>
    <p>Your email is used only to send you the private link for editing your display, and to tell you when it’s live. We don’t add you to a mailing list.</p>
    <h3>When you play the games</h3>
    <p>Your best scores are saved in your own browser (local storage) and aren’t sent to us unless you add them to the leaderboard.</p>
    <p>If you add them, we store the name you pick, your best stars and score for each level, and when you joined and last played. The name, stars and scores are shown publicly on the leaderboard. You get a code to use on other devices: your browser keeps it, and we only store a scrambled version (a keyed hash) that can’t be turned back into it. We also keep a hash of your IP address from when you joined, to deal with abuse.</p>
    <p>If you ask us to email you the code, we use your email address to send that one email and don’t keep it.</p>
    <h3>Moderator accounts</h3>
    <p>Moderators sign in with an email address and password. We store the email and a secure hash of the password, never the password itself, plus a sign-in cookie that lasts ${config.sessionDays} days.</p>

    <h2 id="services">Services that handle your information</h2>
    <ul>
      <li><a href="https://www.cloudflare.com/privacypolicy/" rel="noopener">Cloudflare</a> carries all traffic to the site and protects it from attacks, so it sees your IP address and the pages you visit. Its Turnstile check on the add form sees details of your browser to tell people from bots. Photos may be stored with Cloudflare R2.</li>
      <li>Map images are loaded straight from ${tileProvider()}, which sees your IP address and the area of the map you’re viewing.</li>
      <li><a href="https://www.zoho.com/privacy.html" rel="noopener">Zoho Mail</a> sends our emails, so it handles the email address you give us and the message.</li>
      <li>Directions open in Google Maps or Apple Maps, and the Discord button opens Discord. Those services’ own privacy policies apply once you’re there.</li>
    </ul>
    <p>Some of these services store data outside Australia, including in the United States.</p>

    <h2 id="keep">How long we keep it</h2>
    <ul>
      <li>Displays stay on the map for the season they were added in. After that they’re kept so their owners can relist them next year, and so past suburb pages keep working. You can ask us to delete yours any time.</li>
      <li>Ratings, visits and view counts are kept with the display and deleted when it is.</li>
      <li>Expired moderator sign-ins are cleared automatically.</li>
      <li>Leaderboard names and scores are kept until you leave the leaderboard or a moderator removes them.</li>
    </ul>

    <h2 id="choices">Your choices</h2>
    <ul>
      <li><strong>Change or take down your display:</strong> use the edit link we emailed you. If you didn’t give an email, or lost the link, ${contact()} and we’ll help once we’re sure it’s yours.</li>
      <li><strong>Your house was added by someone else:</strong> ${legal()} with the address and we’ll take it down.</li>
      <li><strong>See or correct what we hold about you:</strong> ${legal()}. We’ll reply within 30 days.</li>
      <li><strong>Take your name off the games leaderboard:</strong> press your name beside the levels in any game, then “Leave the leaderboard”. Your name and scores are deleted from our server straight away.</li>
      <li><strong>Clear your browser’s cookie and storage</strong> to remove your voter cookie and saved trail. Your past ratings stay counted, but can no longer be linked to you.</li>
    </ul>

    <h2 id="children">Children</h2>
    <p>The map is for families, but adding a display or giving an email is for adults. If you’re under 18, ask a parent or carer to add your display. Anyone can join the games leaderboard, which only asks for a made-up name; don’t use your real full name.</p>

    <h2 id="complaints">Questions and complaints</h2>
    <p>For anything about your privacy, ${legal()}. If you’re not happy with our answer, you can complain to the <a href="https://www.oaic.gov.au/privacy/privacy-complaints" rel="noopener">Office of the Australian Information Commissioner</a>.</p>
    <p>If we change this policy, we’ll update the date at the top. If a change affects how we use information you’ve already given us, we’ll say so on the site first.</p>
    <p>See also our <a href="/terms">terms of use</a>.</p>
    </article>`;
}

export function termsBody() {
  return `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Map</a></nav>
    <article class="legal">
    <h1>Terms of use</h1>
    <p class="lede">Lights Down Under is a free community map of Christmas light displays across Australia, run by Forcequit. By using the site you agree to these terms.</p>
    <p class="legal-updated">Last updated ${LEGAL_UPDATED}</p>

    <h2 id="visiting">Visiting displays</h2>
    <ul>
      <li>Displays are at people’s homes. Stay on the footpath unless a display is marked as walk-in, keep the noise down, and leave when the lights go off.</li>
      <li>Park legally, don’t block driveways, and follow the road rules. Never use the site while you’re driving: let a passenger do it.</li>
      <li>Supervise children, and take care near roads, power cables and decorations.</li>
      <li>Hours, dates and details come from the community and can change without notice. Displays can be off because of weather, faults or the owner’s plans. We can’t promise any display will be on, or that its details are right.</li>
    </ul>

    <h2 id="adding">Adding a display</h2>
    <ul>
      <li>Only add displays that can be seen from a public street or that the owner opens to visitors.</li>
      <li>If it isn’t your house, add it only if it’s clearly decorated for the public to see. If the owner asks, we’ll take it down.</li>
      <li>Only upload photos you took or have permission to use. Don’t include people’s faces, car number plates or anything private where you can avoid it.</li>
      <li>Keep descriptions accurate and friendly. No advertising, offensive content, or anything unlawful.</li>
    </ul>
    <p>Every display is checked by a moderator before it appears. We can edit, refuse, hide or remove any listing, photo, rating or light street at any time, for any reason, including after a report.</p>

    <h2 id="content">Your photos and details</h2>
    <p>You keep ownership of what you upload. You give Forcequit a free, non-exclusive licence to store, resize, show and share it on Lights Down Under and in posts promoting the site, including in share previews on social media and on printed yard signs. The licence ends when your display is removed, except for copies already shared.</p>
    <p>You promise you’re allowed to give us this licence, and that what you upload doesn’t break anyone’s rights or the law.</p>

    <h2 id="ratings">Ratings, visits and reports</h2>
    <p>Rate displays honestly and only once. Don’t use scripts, many devices or other tricks to change ratings or rankings. We may remove ratings we believe are unfair and limit anyone who abuses the site.</p>
    <p>Only report a display when something is actually wrong with it.</p>

    <h2 id="edit-links">Edit links and accounts</h2>
    <p>Anyone with a display’s edit link can change or remove it, so keep it to yourself. Moderators must keep their password secret and are responsible for what’s done under their account.</p>

    <h2 id="misuse">Don’t misuse the site</h2>
    <p>Don’t try to break, overload or get around the site’s security, collect data from it in bulk, or use it to harass or track anyone.</p>

    <h2 id="liability">Our responsibility</h2>
    <p>The site is free and offered as it is. We do our best to keep it running and accurate, but we don’t guarantee it will always be available, error-free, or that the displays listed are safe or as described.</p>
    <p>To the extent the law allows, Forcequit isn’t liable for any loss or harm from using the site or visiting a display, including travel costs, accidents or damage. Nothing in these terms limits rights you have under the Australian Consumer Law that can’t be excluded.</p>
    <p>Links to Google Maps, Apple Maps, Discord and other sites are for convenience. We don’t control them, and their own terms apply.</p>

    <h2 id="changes">Changes and contact</h2>
    <p>We may update these terms. The date at the top shows the latest version, and using the site after a change means you accept it. These terms are governed by the laws of New South Wales, Australia.</p>
    <p>Takedown requests, copyright complaints or anything about these terms: ${legal()}. For general questions or help with the site, ${contact()}. Our <a href="/privacy">privacy policy</a> explains how we handle your information.</p>
    </article>`;
}
