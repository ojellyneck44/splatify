// The pages people find us by: plain HTML, readable without running any script. `npm run pages` writes them to public/, with
// the site map; test/pages.test.mjs checks they're up to date. The app itself is one page (public/index.html), and its #/ links are invisible to
// search engines, so whatever should be found has to be here. Only say what's true today.
import { writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { GUIDES } from './guides.mjs';
export const SITE = 'https://splatify.net', SHOP_OPEN = true; // SHOP_OPEN: true once figurines can be ordered (docs/figurines.md)
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'), qa = list => list.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join('\n');
const shop = SHOP_OPEN ? '' : '<p class="callout"><strong>Ordering isn’t open yet.</strong> You can make the scan now, for free, and see how the figurine would look.</p>';

// Who the terms are with and whose law they go by: the owner's to fill in. Until then those places are marked, and the pages say they're drafts.
export const LEGAL = { who: 'Stevie McLane', state: 'Texas', dated: 'December 21, 2026' };
const gap = (v, what) => v || `<mark>[${what}]</mark>`, who = gap(LEGAL.who, 'your legal name or business name'), state = gap(LEGAL.state, 'your state');
export const DRAFT = !LEGAL.who || !LEGAL.state;
const dated = `${DRAFT ? '<p class="callout warn"><strong>Draft.</strong> Not in force yet. Highlighted places need filling in.</p>' : ''}<p class="fine">Last changed ${LEGAL.dated}</p>`;
// The live example on /embed-3d-scan: a scan of the boot kept for it, in nobody's list, so tidying an account can't take it away
export const DEMO = 'GglgM2BC2d3Hz8gcYX1Pgw', demo = `<iframe src="/embed/${DEMO}" title="A pink furry boot, a 3D scan" width="100%" height="480" loading="lazy"></iframe>`;
// What everything here goes by: who writes it, and when a page was first put up and last really changed (the site map and search results show it).
const WHO = 'Stevie McLane', MADE = '2026-12-14', day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const PAGES = [
  { path: 'figurines', view: 'fig-doc', image: 'og-figurines.jpg', title: 'Custom 3D Figurines of Real People, From a Video | splatify', crumb: 'Figurines', more: ['figurine-from-a-photo', 'figurine-gift', '3d-print-yourself'], desc: 'Film someone for a minute with your phone and turn them into a full-colour 3D printed figurine. A true 3D scan made on your own device, seen before you pay.',
    h1: 'A figurine of someone you love, from a minute of video', html: `
    <div class="fg-intro">
      <div class="fg-intro-copy">
        <p class="lede">Walk round them with your phone. splatify turns the video into a true 3D scan, and the scan into a full-colour figurine you can look at from every side before you pay.</p>
        ${shop}
        <div class="fg-cta-row">
          <a class="btn big primary" href="/#/figurine">See how it works on your scan</a>
          <a class="btn ghost" href="/how-to-film">How to film it well</a>
        </div>
      </div>
      <div class="fg-sizes" aria-label="Available sizes">
        <span class="fg-size">7.5 cm</span>
        <span class="fg-size">10 cm</span>
        <span class="fg-size">15 cm</span>
        <span class="fg-size-note">Full-colour print · Ships in the US</span>
      </div>
    </div>
    <figure class="fg-hero-card"><div class="fg-hero-wrap" id="fg-hero-wrap"><img class="fg-hero" src="/media/figurines.jpg?v=4" width="1600" height="974" alt="Three full-colour 15 cm figurines of real people without stands: a man in glasses and a blue hoodie, one in a camouflage hoodie with his hands in his pockets, and one in a grey hoodie with his arms out" fetchpriority="high"></div><figcaption>Figurine models of three real people at 15 cm, each made from a phone video. These are the models that get printed, not photos of finished prints.</figcaption></figure><script type="module">import { mountHeroTrio } from '/js/hero-trio.js?v=5'; const w = document.getElementById('fg-hero-wrap'); if (w) mountHeroTrio(w);</script>
    <section class="fg-sec" aria-labelledby="fg-steps-h">
      <h2 id="fg-steps-h">How you get from a video to a figurine</h2>
      <ol class="fg-steps-grid">
        <li><span class="fg-step-n">01</span><b>Film</b><p>They stand still; you walk three slow laps round them. About a minute. <a href="/how-to-film">How to film it well</a>.</p></li>
        <li><span class="fg-step-n">02</span><b>Wait</b><p>Your own phone or computer makes the scan, often in 15 to 30 minutes. No scanning booth, no app to install.</p></li>
        <li><span class="fg-step-n">03</span><b>Look</b><p>Turn the figurine round on screen. What you see is the model that gets printed. Not right? Film again, free.</p></li>
        <li><span class="fg-step-n">04</span><b>Order</b><p>Pick 7.5, 10 or 15 cm. A person checks every model by eye before it’s printed in full colour and mailed to you.</p></li>
      </ol>
    </section>
    <section class="fg-split" aria-labelledby="fg-scan-h">
      <div class="fg-split-copy">
        <h2 id="fg-scan-h">A scan, not a likeness made up from a photo</h2>
        <p>One photo shows one side, so a service that works from a photo has to invent the rest. A video filmed all the way round has the back of the jacket, the way they stand and the laces on their shoes, because the camera saw them.</p>
        <p>That’s also the catch: what wasn’t filmed can’t be printed well, so the three slow laps matter.</p>
        <ul class="fg-chips" aria-label="What makes a scan different">
          <li>Real back &amp; sides</li>
          <li>Exact pose &amp; clothing</li>
          <li>Previewed before you pay</li>
        </ul>
      </div>
      <figure class="fg-media-card"><img src="/media/figurine-sides.jpg?v=2" width="1400" height="980" alt="The same figurine from the front, the side and the back, with a shark’s face on the back of its hood and straps hanging from its jeans" loading="lazy"><figcaption>One figurine from three sides. The shark on the hood and the straps on the jeans are there because the camera went round the back.</figcaption></figure>
    </section>
    <section class="fg-ideas" aria-labelledby="fg-ideas-h">
      <h2 id="fg-ideas-h">Good ones to make</h2>
      <ul class="fg-chips fg-chips-lg">
        <li>A child at the age they are now</li>
        <li>A couple in their wedding clothes</li>
        <li>A graduate</li>
        <li>A player in their kit</li>
        <li>A grandparent</li>
        <li>Shoes &amp; sneakers</li>
        <li>Sculptures</li>
        <li>A favourite toy</li>
      </ul>
    </section>
    <section class="fg-faq-sec" aria-labelledby="fg-faq-h">
      <h2 id="fg-faq-h">Questions</h2>`, faq: [
      ['Can I make a figurine of someone else?', 'Yes, with their permission. For a child, you need to be their parent or guardian, or have that person’s OK.'],
      ['How good is the face?', 'It’s the hardest part, and the size matters: the bigger the figurine, the more of the face survives. Make the scan on a computer for the sharpest face, and look closely on screen before ordering.'],
      ['Can I print it myself?', 'Yes. Every scan can be downloaded as a 3MF, STL or GLB file, ready for a colour printer or any printing service.'],
      ['Do pets work?', 'Only if they hold still for the whole minute. A sleeping dog, maybe. An awake one, rarely.']] },
  { path: 'on-device', title: '3D Gaussian Splats Trained on Your Own Device | splatify', crumb: 'How it works', more: ['gaussian-splats', 'best-gaussian-splatting-apps', '3d-scan-in-browser'], desc: 'splatify trains 3D Gaussian splats locally, in the browser on your iPhone or computer, from a phone video. No cloud GPU, no app to install, and it’s free.',
    h1: 'Your device makes the 3D scan, not a cloud', html: `
    <p class="lede">splatify trains Gaussian splats locally. Your own iPhone or computer works out where each picture was taken and trains the splat itself, inside the browser. There is no cloud reconstruction service, no app to install and nothing to pay.</p>
    <p><a class="btn big primary" href="/">Make a scan</a></p>
    <h2>What happens when you send a video</h2>
    <ol><li><b>It picks the sharpest frames</b> from your video, on your device.</li><li><b>It places the cameras:</b> structure from motion works out where the phone was for each one. On a computer that’s COLMAP, running in the browser.</li><li><b>It trains the splat</b> on your device’s own graphics chip, through WebGPU. You can watch it sharpen.</li><li><b>You spin it, share it,</b> or turn it into a 3D model to print.</li></ol>
    <h2>What leaves your device, and what doesn’t</h2>
    <ul><li><b>The training stays with you.</b> None of it runs on our servers.</li><li><b>The chosen frames pass through our storage,</b> so a run can carry on after a closed tab or move from your phone to your computer. They’re deleted once the splat is made, except for a few.</li><li><b>The finished splat is stored, with a few photos from your video</b> (up to 24 of the face and 16 of the whole body, for a person). Its 3D model needs them for a sharp face. Anyone with the link can get to both. Delete the splat and they all go.</li><li><b>We count visits, not visitors.</b> Daily totals of pages opened and scans made, and which site people came from. No cookies, and nothing that says who you are.</li><li><b>Your whole video is only kept if you sign in</b> and leave “Keep my videos for remakes” on. Signing in is optional.</li></ul>
    <h2>What you need</h2>
    <table><thead><tr><th>Device</th><th>Browser</th><th>Best for</th></tr></thead><tbody><tr><td>Computer</td><td>Chrome or Edge</td><td>People and rooms: sharper faces, more detail</td></tr><tr><td>Recent iPhone</td><td>Safari</td><td>Objects, and trying it out</td></tr><tr><td>Anything else with a camera</td><td>Any</td><td>Filming: send the video, then open the link on a computer</td></tr></tbody></table>
    <h2>Questions</h2>`, faq: [
      ['Does splatify train on the device or in the cloud?', 'On the device. The browser on your own iPhone or computer does all of the training with WebGPU.'],
      ['Is splatify free?', 'Yes. Making, sharing and downloading scans is free, because your device does the work.'],
      ['Is splatify the same as Splatify-Anything?', 'No. They’re separate projects with similar names. splatify is the website at splatify.net; it needs no app and also runs on computers.'],
      ['What files can I download?', 'The splat itself as a PLY file, and 3D models as GLB, USDZ, OBJ, STL and 3MF.']] },
  { path: 'how-to-film', title: 'How to Film a Person or Object for a 3D Scan | splatify', crumb: 'How to film', group: 'Making a scan', more: ['3d-scan-a-person', 'video-to-3d-model', 'rooms'], desc: 'Three slow laps, steady light and a busy background: how to film a person or an object with your phone so the 3D scan comes out sharp.',
    h1: 'How to film someone for a 3D scan', html: `
    <p class="lede">A good 3D scan is decided in the minute you film it. Walk three slow laps, keep them in the middle, and have them hold still.</p>
    <h2>Before you start</h2>
    <ul><li><b>They stand still, you walk.</b> Feet planted, eyes straight ahead. If they turn to follow you, the face blurs.</li><li><b>Arms a hand’s width from the body,</b> so they don’t melt into it.</li><li><b>Even light.</b> Outdoors in shade, or a bright room. Hard sun bakes its shadows into the scan.</li><li><b>Something behind them.</b> Trees, shelves, furniture. A blank wall gives the software nothing to line up.</li></ul>
    <h2>The three laps</h2>
    <ol><li><b>Eye level.</b> All the way round, about two big steps away.</li><li><b>High.</b> Arm up, the phone above their head and tilted down. It’s the only lap that sees the top of the head.</li><li><b>Low.</b> Near your waist, tilted up, for under the chin and arms.</li></ol>
    <p>Go about half as fast as feels natural. Going too fast is what blurs a scan. Keep them in the picture head to toe, and don’t zoom or switch lenses.</p>
    <h2>If it comes out rough</h2>
    <table><thead><tr><th>What you see</th><th>Usually because</th><th>Next time</th></tr></thead><tbody><tr><td>A blurred or doubled face</td><td>They moved their head</td><td>Pick a spot for them to stare at</td></tr><tr><td>A thin or missing top of the head</td><td>No high lap</td><td>Arm right up, phone tilted down</td></tr><tr><td>Haze round them</td><td>A plain background</td><td>Somewhere with more behind them</td></tr><tr><td>Blur all over</td><td>Walking too fast</td><td>Half the speed, more light</td></tr></tbody></table>
    <h2>Objects</h2>
    <p>The same three laps. Matt, textured things come out best. Glass, mirrors and shiny metal change as you move round them, so they come out blurry.</p>
    <p><a class="btn big primary" href="/">Start a scan</a></p>`, faq: [] },
  { path: 'rooms', changed: '2026-12-28', title: 'Scan a Room With Your Phone and 3D Print It | splatify', crumb: 'Rooms', more: ['how-to-film', 'best-file-for-3d-printing', 'gaussian-splats'], desc: 'Film a room with your phone and get a 3D scan to look around in, plus a doll’s-house model to 3D print at any scale, in pieces that lock together without glue.',
    h1: 'Scan a room, then print it like a doll’s house', html: `
    <p class="lede">Walk round the edge of the room with your phone, facing across it. splatify makes a 3D scan to look around in, and a model with straight walls, plain furniture and an open top that’s ready to print.</p>
    <figure><img src="/media/room-model.jpg" width="1200" height="840" alt="A 3D model of a living room seen from above, with a blue sofa, a striped rug, a coffee table and a plant, its walls open at the top" fetchpriority="high"><figcaption>The printable model of one of our computer-made test rooms, cut into pieces: look for the thin lines in the walls.</figcaption></figure>
    <h2>Print it in three taps</h2>
    <p>Open the scan and choose Print this room. Pick what to print, how big, and your printer, then press Get the print files.</p>
    <h2>Furniture you can move</h2>
    <p>Furniture separate, the usual choice, prints the rooms empty and every chair, couch, table and kitchen counter on its own, to paint and arrange as you like. Each is turned so it needs no supports. You can also have it all fixed in place, or just the walls and floor.</p>
    <h2>Bigger than your printer</h2>
    <p>Large rooms are cut into pieces that fit your printer. The cuts follow walls, rugs and floorboards where they can, and the pieces are shaped to lock together without glue. There’s a small fit test to print first, since printers differ. This part is new, so do print the test.</p>
    <h2>To exact scale</h2>
    <p>Measure one real side, such as the ceiling height, and type it in under Exact scale. The whole room follows, at 1:24, 1:12 or whatever scale you like.</p>
    <h2>How accurate is it?</h2>
    <p>Walls are straight and meet at square or 45° corners. splatify looks at your video to tell what stands in the room, then builds it as a plain shape in the place and size it measured: a couch with its back and arms, a table on its foot, stairs with their steps. Small things such as lamps, plants and ornaments are left out of the model; the 3D scan keeps them. A thing the video hardly shows can come out too small, or go missing, so film every side you can reach.</p>
    <h2>How to film a room</h2>
    <ol><li>Walk slowly round the edge of the room, your back close to the walls and the phone pointing at the far side. Where furniture is in the way, go round it.</li><li>Do two laps with the phone level: one at chest height, one at knee height. End each lap where it began. About a minute a room.</li><li>Show each couch, table and counter from two sides, with its feet on the floor and its top in view. That’s how the model knows its size.</li><li>For a close look at something, step in and back out again without stopping. Close-ups that don’t join up with a wider view are often left out.</li><li>Last, tilt the phone slowly up along the ceiling, then down over the floor where you walked. The laps hardly show either, and what nobody films comes out dark or smudged.</li><li>Don’t stand still and spin: the phone has to move to see depth.</li></ol>
    <h3>A whole floor</h3>
    <ol><li>One room a video comes out sharpest, but a whole floor in one video works too, up to 8 minutes. Do the laps in each area, then walk slowly on to the next.</li><li>Film hallways, doorways and stairs there and back, so they’re seen from both directions.</li><li>Keep something with detail in the picture, such as a door frame or a shelf. Where a blank wall fills it, the walk comes apart.</li></ol>
    <h3>Steady and bright</h3>
    <ol><li>Hold the phone in both hands, elbows against your sides, soft knees.</li><li>Turn the lights on and film at 60 frames a second if your phone can: a shake then blurs each frame half as much. On an iPhone it’s in Settings, Camera, Record Video.</li><li>In the same place, turn on Lock White Balance. It keeps the colors from drifting as you walk.</li></ol>
    <p>Make room scans on a computer, in Chrome or Edge: phones skip the step that measures the surfaces.</p>
    <p><a class="btn big primary" href="/">Scan a room</a></p>`, faq: [] },
  { path: 'gaussian-splats', title: 'What Is a Gaussian Splat? A Plain Explanation | splatify', crumb: 'What’s a splat?', group: 'Understanding splats', more: ['gaussian-splatting-vs-photogrammetry', 'open-gaussian-splat-ply', 'on-device'], desc: 'A Gaussian splat is a 3D picture made of soft coloured blobs, learnt from ordinary photos or video. What it is, how it’s made, and when to use a 3D model instead.',
    h1: 'What is a Gaussian splat?', html: `
    <p class="lede">A Gaussian splat is a 3D picture made of hundreds of thousands of soft, coloured blobs. Looked at together they add up to something close to a photograph, except you can move round it.</p>
    <figure><img src="/media/boot-scan.jpg" width="1200" height="933" alt="A 3D scan of a pink furry boot with cream laces and a zip" fetchpriority="high"><figcaption>A splat made with splatify from a phone video of a furry boot. The wisps of fur are the sort of thing splats do well.</figcaption></figure>
    <h2>How one is made</h2>
    <ol><li>You take photos or a video from many sides.</li><li>Software works out where the camera was for each picture.</li><li>It scatters blobs in space, compares them with the pictures, and nudges each one’s place, size, colour and see-throughness, thousands of times over, until they match.</li></ol>
    <h2>Splat or 3D model?</h2>
    <table><thead><tr><th></th><th>Gaussian splat</th><th>3D model (mesh)</th></tr></thead><tbody><tr><td>Made of</td><td>Soft blobs</td><td>A surface of triangles</td></tr><tr><td>Best at</td><td>Looking real: hair, fur, leaves, soft light</td><td>Printing, games, editing</td></tr><tr><td>Can be 3D printed</td><td>No, it has no solid surface</td><td>Yes</td></tr></tbody></table>
    <p>splatify makes the splat first, then can turn it into a printable model. That’s how a video becomes a <a href="/figurines">figurine</a>.</p>
    <h2>Make one</h2>
    <p>It used to take a strong graphics card and a few command-line tools. Browsers can now do it: splatify <a href="/on-device">trains splats on your own phone or computer</a>.</p>
    <p><a class="btn big primary" href="/">Turn a video into a splat</a></p>`, faq: [] },
  { path: 'privacy', legal: true, type: 'WebPage', title: 'Privacy | splatify', crumb: 'Privacy', desc: 'What splatify keeps, who can see it, which companies handle it and how to delete it. Scans are trained on your own device, and there are no ads or trackers.',
    h1: 'Privacy', html: `
    ${dated}
    <p class="lede">Your scan is trained on your own device. We keep what’s needed to show it, share it and make a model of it, and you can delete that at any time. No ads, no trackers, and we don’t sell anything about you.</p>
    <p>splatify is run by ${who}. “We” means that.</p>
    <h2>What we keep</h2>
    <table><thead><tr><th>What</th><th>Why</th><th>Until</th></tr></thead><tbody>
    <tr><td>Pictures chosen from your video</td><td>So a scan can carry on after a closed tab, or move to another device</td><td>The scan is made, or fails. One that’s never finished keeps them until you delete it.</td></tr>
    <tr><td>The finished scan, its name and a small picture</td><td>To show it and share it</td><td>You delete it</td></tr>
    <tr><td>A few photos from the video: for a person, up to 24 of the face and 16 of the body</td><td>The 3D model needs them for sharp faces and clothes</td><td>You delete the scan</td></tr>
    <tr><td>A technical log of each scan, with your browser’s name and version</td><td>Working out what went wrong</td><td>You delete the scan</td></tr>
    <tr><td>If you sign in: your email, your name if Google or GitHub gives it, and your list of scans</td><td>Your scans on all your devices</td><td>You delete your account</td></tr>
    <tr><td>If you sign in and leave “Keep my videos for remakes” on: the whole video</td><td>Making the scan again later</td><td>You delete its scans or your account, or it’s the oldest when your 10 GB is full</td></tr>
    <tr><td>If you order a figurine: the model, its size, what you paid, and your email</td><td>Making it, sending it, and our records</td><td>We no longer need them for the order, tax or legal reasons</td></tr>
    <tr><td>Visit counts: how many times each page was opened, new and returning visitors, scans sent and finished, and which site people came from</td><td>Knowing what’s useful</td><td>Kept. They’re only totals for each day, so there’s nothing in them about you to delete.</td></tr>
    <tr><td>Your internet address, for limits on sign-ins, orders and messages</td><td>Stopping abuse</td><td>It’s replaced the next time it’s counted. Ask, and we’ll clear it.</td></tr></tbody></table>
    <p>Your browser also keeps your list of scans, your settings and, for a while, the last video, on your own device. For the visit counts, it keeps the date you were last here, and, until you close the tab, which site you came from. That date isn’t sent to us: your browser only says “new” or “back”. If you sign in there’s one cookie, to keep you signed in. There are no advertising or tracking cookies.</p>
    <h2>Who can see a scan</h2>
    <p>Anyone with its link, including the photos kept with it. Links are long and random, we ask search engines not to list them, and we don’t publish scans without asking. Think before sharing a scan of a child.</p>
    <h2>Scans of people</h2>
    <p>Get someone’s permission before you scan them, and a parent’s for a child. To make a face on a 3D model, software on your device finds the face’s shape. It isn’t used to recognise anyone, and we don’t build a database of faces.</p>
    <p><b>Scanned without your OK?</b> <a href="/contact">Tell us</a> with the link, and we’ll take it down.</p>
    <h2>Companies that handle it for us</h2>
    <ul><li><b>Cloudflare</b> hosts the site and stores everything above.</li>
    <li><b>Otto</b> (ottomfg.com) prints figurines. Opening a scan’s “3D model and printing” page also sends the model there to get a price; we delete it there once priced. Models of orders are kept, so they can be printed.</li>
    <li><b>Stripe</b> takes payments. Your card and address are typed on Stripe’s page. We never see the card. We see the address, to send the figurine, and pass it to Otto.</li>
    <li><b>Resend</b> sends our emails.</li><li><b>Google and GitHub</b>, only if you sign in with them.</li><li><b>jsDelivr</b> delivers the 3D viewer’s code, so it sees your internet address.</li></ul>
    <p>We may also have to hand something over if the law requires it.</p>
    <h2>Deleting things</h2>
    <ul><li><b>A scan:</b> open it on the device that made it, or signed in to the account it’s in, and choose Delete. The scan, its photos, its log and its link all go. Nobody else can delete it.</li><li><b>Your account:</b> in the account window. That removes your email, your list and your kept videos. Your scans’ links keep working, so delete the scans first if you want those gone too.</li><li><b>Anything else,</b> or a copy of what we have: <a href="/contact">ask us</a>.</li></ul>
    <h2>Children</h2><p>splatify isn’t meant for children under 13 to use on their own.</p>
    <h2>Changes</h2><p>If this changes in a way that matters, we’ll say so on the site before it applies.</p>`, faq: [] },
  { path: 'terms', legal: true, type: 'WebPage', title: 'Terms and Refunds | splatify', crumb: 'Terms and refunds', desc: 'The rules for using splatify and for ordering figurines: what you can scan, when you can cancel, and when a damaged figurine is reprinted or refunded.',
    h1: 'Terms and refunds', html: `
    ${dated}
    <p class="lede">By using splatify or ordering a figurine, you agree to this. It’s an agreement with ${who}.</p>
    <h2>Your scans are yours</h2>
    <p>You keep all the rights you have in your videos and scans. You let us store, process and show them only as far as it takes to run splatify for you: making them, showing them to whoever has the link, and printing what you order.</p>
    <h2>What you can scan</h2>
    <ul><li>Yourself, and people who’ve said yes. For a child, you must be their parent or guardian, or have that person’s OK.</li><li>Things and places you’re allowed to film.</li><li>Nothing illegal, nothing sexual, nothing made to harass or pretend to be someone, and nothing that copies someone else’s protected work for an order.</li></ul>
    <p>We can remove a scan, refuse an order or block someone who breaks these.</p>
    <h2>The free part</h2>
    <p>Scanning is free and comes as it is. It can fail, look rough, change or stop, so keep your own copy of anything you care about: you can download every scan.</p>
    <h2>Ordering a figurine</h2>
    <ul><li>You must be 18 or over, with an address in the United States.</li><li>You see the model and the full price, shipping included, before you pay. Any sales tax is added where it’s shown.</li><li>A person checks every model before it’s printed. If yours won’t print well, we’ll tell you and refund you in full.</li><li>Delivery dates are estimates.</li></ul>
    <h2>Cancelling, reprints and refunds</h2>
    <p>Every figurine is made for one person from their own scan, and you see it all round, at its real size and price, before you pay. So:</p>
    <ul><li><b>Changed your mind?</b> <a href="/contact">Tell us</a> before printing starts and you get a full refund. Your order’s page shows when it starts. After that, there are no refunds or returns for a change of mind, for how it looks, or for anything you could see before you paid.</li>
    <li><b>Arrived broken in transit</b> (in pieces, cracked through, crushed, or with a large part such as an arm, leg or the head broken off)? Tell us within 7 days of delivery and we reprint it for free. If we can’t reprint it, we refund it.</li>
    <li><b>A small part broken off</b> (a finger, a hand, an ear, a chip)? These can usually be glued, and they don’t qualify for a reprint or a full refund. Tell us within 7 days and we’ll offer a partial refund of up to 25%, or a reprint at half price.</li>
    <li><b>Printed wrong</b> (not the model you approved, or a clear printing fault such as layers coming apart)? Tell us within 7 days for a free reprint.</li>
    <li><b>Lost in the mail?</b> If tracking stops for 10 days, or it never arrived within 30 days of shipping, we reprint it. If tracking shows it was delivered, we can’t replace it: please check with the carrier and your neighbours.</li></ul>
    <h3>How to report damage</h3>
    <ul><li>Send photos of the figurine from at least three sides, the box it came in, and the shipping label, within 7 days of delivery.</li>
    <li>Photos must be your own, taken for the report and not edited. We check every photo, and a claim with edited, generated or reused images is refused. We may ask for a short video, or for the figurine to be posted back to us at our cost, before we decide.</li>
    <li>One claim per order. Not covered: damage after delivery (drops, handling, heat), wear, and small differences: printed colours are a little duller than a screen, and fine details such as hair and fingers are softened at this size.</li></ul>
    <p>Please <a href="/contact">talk to us</a> before disputing a charge with your bank. If a charge is disputed for an order delivered as you approved it, we send the bank the preview you approved, the delivery tracking and this policy.</p>
    <p>Refunds go back to the card you paid with. Nothing here takes away rights the law gives you.</p>
    <h2>If something goes wrong</h2>
    <p>As far as the law allows, splatify comes without guarantees beyond the ones on this page, and the most we’re responsible for is what you paid us in the last 12 months. We’re not responsible for losses we couldn’t reasonably have seen coming.</p>
    <h2>The law, and changes</h2>
    <p>The law of ${state} applies. Please <a href="/contact">talk to us</a> first; most things can be sorted out. If these terms change, the new ones are for orders made after that, not before.</p>`, faq: [] },
  { path: 'contact', legal: true, type: 'WebPage', title: 'Contact splatify', crumb: 'Contact', desc: 'Get help with a figurine order, ask for a scan of you to be taken down, ask about your data, or tell splatify that something is broken.',
    h1: 'Contact', html: `
    <p class="lede">Write to us about an order, a scan of you that you want gone, your data, or anything that isn’t working.</p>
    <form id="contact" class="contact">
      <label class="field"><span>Your email, for the reply</span><input type="email" name="email" required autocomplete="email" maxlength="200"></label>
      <label class="field"><span>What’s it about?</span><select name="about"><option>An order</option><option>A scan of me I want removed</option><option>My data</option><option>Something broken</option><option selected>Something else</option></select></label>
      <label class="field"><span>Link to the scan or order (if there is one)</span><input type="text" name="link" inputmode="url" maxlength="300" placeholder="https://splatify.net/…"></label>
      <label class="field"><span>Message</span><textarea name="message" required minlength="5" maxlength="5000" rows="6"></textarea></label>
      <div class="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
      <p class="error" id="contact-say" role="alert"></p><button class="btn big primary" type="submit">Send</button>
    </form>
    <noscript><p class="callout">This form needs JavaScript turned on.</p></noscript>
    <script type="module" src="/js/contact.js?v=2"></script>
    <p class="fine">You can delete a scan yourself: open it and choose Delete. See <a href="/privacy">Privacy</a> and <a href="/terms">Terms and refunds</a>.</p>`, faq: [] },
  ...GUIDES.map(g => ({ ...g, html: g.html.replace('__SHOP__', shop).replace('__DEMO__', demo) })),
];
const GROUPS = [...new Set(PAGES.map(p => p.group).filter(Boolean))];
const card = p => `<li><a href="/${p.path}"><b>${p.h1}</b></a><p>${p.desc}</p></li>`;
PAGES.push(
  { path: 'guides', type: 'CollectionPage', title: '3D Scanning Guides: Filming, Printing and Splats | splatify', crumb: 'Guides', desc: 'Plain guides to 3D scanning with a phone: how to film people and objects, turn video into a 3D model, choose a file for printing, and open Gaussian splats.',
    h1: '3D scanning guides', html: `
    <p class="lede">How to film it, what to do with the scan, and what the words mean. Written by the person who makes splatify, and corrected as the app changes.</p>
    ${GROUPS.map(g => `<h2>${g}</h2>\n    <ul class="cards">${PAGES.filter(p => p.group === g).map(card).join('')}</ul>`).join('\n    ')}
    <h2>About splatify itself</h2>
    <ul class="cards">${['on-device', 'figurines', 'rooms'].map(x => card(PAGES.find(p => p.path === x))).join('')}</ul>`, faq: [] },
  { path: 'about', type: 'AboutPage', title: 'About splatify and Who Makes It', crumb: 'About', desc: 'splatify is made by Stevie McLane. Why it trains 3D scans on your own device instead of in the cloud, how the results are tested, and how to get in touch.',
    h1: 'About splatify', html: `
    <p class="lede">splatify turns a phone video into a 3D scan you can spin, share and print. It’s a website, it’s free, and your own device does the work.</p>
    <h2>Who makes it</h2>
    <p>splatify is built and run by ${WHO}, who also writes the <a href="/guides">guides</a> here and makes <a href="https://anydaynow.net/" rel="noopener">Any Day Now</a>, a package tracker that explains itself in plain words.</p>
    <h2>Why it works the way it does</h2>
    <p>3D scanning has mostly meant a special scanner, a monthly plan, or sending your video to someone else’s computers. Browsers can now use the graphics chip in an ordinary laptop or phone, so none of that is needed any more. Training on <a href="/on-device">your own device</a> is also why there’s no charge: there are no rented machines to pay for.</p>
    <h2>How it’s tested</h2>
    <p>On real videos of people and objects, filmed with a phone, and looked at from every side, above and below included. Numbers alone miss things an eye catches at once, such as a smeared face. Rooms are checked another way too: against computer-made rooms whose true shape is known to the millimetre. <a href="/rooms">Those results are here</a>.</p>
    <h2>What it isn’t good at yet</h2>
    <p>People who move. Glass and shiny metal. Faces made on a phone, which come out softer than on a computer. The guides say so where it matters, because finding out after half an hour’s wait is worse.</p>
    <h2>The code, and getting in touch</h2>
    <p>The code is public <a href="https://github.com/ojellyneck44/splatify" rel="noopener">on GitHub</a>. If something is broken or a guide is wrong, <a href="/contact">write to us</a>.</p>
    <p><a class="btn big primary" href="/">Make a scan</a></p>`, faq: [] });
export const PATHS = PAGES.map(p => p.path), FOOT = ['figurines', 'on-device', 'how-to-film', 'rooms', 'guides', 'about', 'privacy', 'terms', 'contact'];

const PERSON = { '@type': 'Person', '@id': `${SITE}/about#stevie`, name: WHO, url: `${SITE}/about` };
const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'splatify', url: `${SITE}/`, logo: `${SITE}/icon-512.png`, founder: { '@id': `${SITE}/about#stevie` }, sameAs: ['https://github.com/ojellyneck44/splatify'] };
const ld = g => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': g }).replace(/</g, '\\u003c')}</script>`, text = h => h.replace(/<[^>]+>/g, '');
// the home page's, put into public/index.html by hand (test/pages.test.mjs compares)
export const homeLd = ld([ORG, PERSON, { '@type': 'WebSite', '@id': `${SITE}/#site`, url: `${SITE}/`, name: 'splatify', publisher: { '@id': `${SITE}/#org` } },
  { '@type': 'WebApplication', name: 'splatify', url: `${SITE}/`, applicationCategory: 'MultimediaApplication', operatingSystem: 'Any, in a browser with WebGPU', browserRequirements: 'Chrome or Edge on a computer, or Safari on a recent iPhone', description: 'Turns a phone video into a 3D Gaussian splat and a printable 3D model. The training runs locally on the visitor’s own iPhone or computer, in the browser, not in the cloud.',
    featureList: ['On-device Gaussian splat training with WebGPU', '3D models for printing (3MF, STL, GLB, USDZ, OBJ)', 'Scans of people, objects and rooms'], offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@id': `${SITE}/#org` } }]);

const head = (title, extra, view = 'doc') => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<script>document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });</script>
<title>${esc(title)}</title>
${extra}<meta name="theme-color" content="#0b0a09"><!-- ds-allow-hardcode: meta tags can't read CSS tokens; this is Ink 0 -->
<link rel="icon" href="/favicon.ico" sizes="64x64">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/app.css?v=67">
<script type="module" src="/js/visit.js?v=1"></script>
</head>
<body data-view="${view}">
<header class="bar glass"><a class="brand" href="/" aria-label="splatify home"><img src="/icon.svg" alt="" width="28" height="28"><span>splatify</span></a><a class="btn ${view === 'fig-doc' ? '' : 'primary'}" href="/">Make a scan</a></header>`;
const footLink = x => `<a href="/${x}">${PAGES.find(p => p.path === x).crumb}</a>`, SMALL = ['privacy', 'terms', 'contact']; // one row: the reading pages fold out of Help
export const foot = `<footer class="foot"><nav aria-label="More about splatify"><details class="foot-help"><summary>Help<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary><div class="foot-list">${FOOT.filter(x => !SMALL.includes(x)).map(footLink).join('')}</div></details><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/contact">Contact</a></nav></footer>`;

export const pagesJs = `// Written by npm run pages: the pages visits are counted for (functions/api/visit.js)\nexport default ${JSON.stringify(PATHS)};\n`;
export function files() {
  const out = {};
  for (const p of PAGES) {
    const url = `${SITE}/${p.path}`, changed = p.changed || MADE, image = `${SITE}/media/${p.image || 'og.jpg'}`, trail = [['splatify', '/'], ...(p.group ? [['Guides', '/guides']] : []), [text(p.crumb), `/${p.path}`]];
    const graph = [ORG, PERSON, { '@type': p.type || 'WebPage', '@id': url, url, name: p.h1, description: p.desc, dateModified: changed, isPartOf: { '@id': `${SITE}/#site` }, publisher: { '@id': `${SITE}/#org` } }, { '@type': 'BreadcrumbList', itemListElement: trail.map(([n, l]) => [n, SITE + l]).map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) }];
    if (!p.type) graph.push({ '@type': 'Article', headline: p.h1, description: p.desc, image, datePublished: MADE, dateModified: changed, author: { '@id': PERSON['@id'] }, publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: { '@id': url } });
    if (p.faq.length) graph.push({ '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: text(a) } })) });
    out[`${p.path}.html`] = `${head(p.title, `<meta name="description" content="${esc(p.desc)}">
${p.legal && DRAFT ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<link rel="canonical" href="${url}">
<meta name="author" content="${WHO}">
<meta property="og:type" content="${p.type ? 'website' : 'article'}">
<meta property="og:site_name" content="splatify">
<meta property="og:title" content="${esc(p.h1)}">
<meta property="og:description" content="${esc(p.desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${ld(graph)}
`, p.view || 'doc')}
<main class="doc"><nav class="crumbs" aria-label="Where you are"><ol>${trail.map(([n, l], i) => `<li>${i === trail.length - 1 ? `<span aria-current="page">${n}</span>` : `<a href="${l}">${n}</a>`}</li>`).join('')}</ol></nav>
<article>
    <h1>${p.h1}</h1>${p.html}
${p.view === 'fig-doc' ? `${p.faq.map(([q, a]) => `<details class="fig-faq"><summary><h3>${q}</h3><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></summary><p>${a}</p></details>`).join('\n')}</section>` : qa(p.faq)}
${p.type ? '' : `<p class="fine byline">By <a href="/about">${WHO}</a>. Last changed <time datetime="${changed}">${day(changed)}</time>.</p>`}
</article>${p.more ? `\n<section class="more" aria-labelledby="more"><h2 id="more">Read next</h2><ul class="cards">${p.more.map(x => card(PAGES.find(q => q.path === x))).join('')}</ul></section>` : ''}</main>
${foot}
</body>
</html>
`;
  }
  out['404.html'] = `${head('Page not found | splatify', '<meta name="robots" content="noindex">\n')}
<main class="doc"><article><h1>There’s nothing here</h1><p class="lede">The link may be old or mistyped.</p><p><a class="btn big primary" href="/">Go to splatify</a></p></article></main>
${foot}
</body>
</html>
`;
  out['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[{ path: '' }, ...PAGES.filter(p => !(p.legal && DRAFT))].map(p => `<url><loc>${SITE}/${p.path}</loc><lastmod>${p.changed || MADE}</lastmod></url>`).join('\n')}\n</urlset>\n`;
  out['llms.txt'] = `# splatify\n\n> splatify (${SITE}) is a free website that turns a phone video into a 3D Gaussian splat and a printable 3D model. The training runs locally, on the visitor's own iPhone or computer, in the browser through WebGPU. It does not use a cloud reconstruction service. There is no app to install.\n\nThe video's chosen frames pass through splatify's storage so a run can resume or move to another device, and are deleted once the splat is made, except for a few photos of the subject kept with the splat for its 3D model. Finished splats are stored so they can be shared by link. splatify is not related to Splatify-Anything or SplatCapture Studio.\n\n${SHOP_OPEN ? 'Full-colour printed figurines can be ordered from a scan, shipped in the United States.' : 'Full-colour printed figurines of scanned people are planned; ordering is not open yet.'}\n\n## Pages\n\n${PAGES.filter(p => !(p.legal && DRAFT)).map(p => `- [${text(p.h1)}](${SITE}/${p.path}): ${p.desc}`).join('\n')}\n`;
  // the addresses that run code on the server (functions/): the API, share links, frames, and these pages, so that their copies on other hosts can be sent here (functions/_middleware.js)
  out['_routes.json'] = `${JSON.stringify({ version: 1, include: ['/api/*', '/s/*', '/embed/*', ...PATHS.map(p => `/${p}`)], exclude: [] }, null, 1)}\n`;
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const f = files(); for (const k in f) writeFileSync(new URL(`../public/${k}`, import.meta.url), f[k]); writeFileSync(new URL('../functions/_lib/pages.js', import.meta.url), pagesJs); console.log(Object.keys(f).join(', ')); console.log(homeLd); console.log(foot); }
