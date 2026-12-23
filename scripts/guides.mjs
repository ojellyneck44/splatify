// The guides: one page for each thing people search for (scripts/pages.mjs wraps them and lists them on /guides). Only what's true today,
// and other makers' prices and limits only from their own pages, with the day they were checked.
const start = (t = 'Make a scan, free') => `<p><a class="btn big primary" href="/">${t}</a></p>`;
export const GUIDES = [
  { path: 'video-to-3d-model', group: 'Making a scan', title: 'Turn a Video Into a 3D Model, Free, in Your Browser', crumb: 'Video to 3D model', desc: 'How to turn a phone video into a 3D model you can print or open in Blender: what to film, how long it takes, and which file to download. Free, with no app.',
    h1: 'How to turn a video into a 3D model', more: ['how-to-film', 'best-file-for-3d-printing', 'photos-to-3d-model'], html: `
    <p class="lede">Film slowly all the way round something, give the video to splatify, and download a 3D model. It’s free, it runs in your browser, and the video is worked on by your own device.</p>
    <h2>Why a video works</h2>
    <p>A video is hundreds of photos taken a small step apart. Software can match the same spot across many of them, work out where the phone was each time, and from that work out the shape. The walking is what makes it possible: if the phone only turns on the spot, nothing shifts, and there’s no depth to find.</p>
    <h2>Step by step</h2>
    <ol><li><b>Film for about a minute.</b> Walk round it three times: level with it, from above, then from below. Videos from 6 seconds to 3 minutes work; a slow minute is best.</li>
    <li><b>Open splatify</b> and choose the video. On a computer, use Chrome or Edge. Filmed on your phone? It can send the job to your computer as a link.</li>
    <li><b>Choose “Isolate the object”</b> if you only want the thing itself, with no floor or table.</li>
    <li><b>Wait.</b> Often 15 to 30 minutes. First you get a splat, a lifelike 3D picture. You can watch it form.</li>
    <li><b>Open “3D model and printing”.</b> This turns the splat into a solid surface with a photo texture, ready to download.</li></ol>
    ${start('Turn a video into 3D')}
    <h2>Which file to download</h2>
    <table><thead><tr><th>You want to</th><th>File</th></tr></thead><tbody><tr><td>Print it in colour</td><td>3MF</td></tr><tr><td>Print it in one colour</td><td>STL</td></tr><tr><td>Use it in Blender, a game or a web page</td><td>GLB</td></tr><tr><td>See it in your room on an iPhone</td><td>USDZ</td></tr><tr><td>Open it in older 3D software</td><td>OBJ</td></tr></tbody></table>
    <h2>What makes a bad model</h2>
    <ul><li><b>It moved.</b> People, pets and plants in the wind come out doubled or blurred.</li><li><b>It shines.</b> Reflections slide as you walk, so glass, mirrors and chrome confuse the matching.</li><li><b>A side was never filmed.</b> The underneath of something on a table can’t be seen, so it can’t be right.</li><li><b>The video is blurred.</b> Walk half as fast as feels natural, in good light.</li></ul>
    <h2>Questions</h2>`, faq: [
      ['Can I use a video I already have?', 'Yes, if the camera travelled round the subject and the subject held still. A clip filmed from one spot won’t work, however good it looks.'],
      ['Do I need a powerful computer?', 'You need a browser with WebGPU, such as Chrome or Edge on a computer, or Safari on a recent iPhone. A better graphics chip finishes sooner.'],
      ['Is the model the right size?', 'A video alone can’t say how big something is. You choose the height when you download a model to print.']] },

  { path: 'photos-to-3d-model', changed: '2026-12-23', group: 'Making a scan', title: 'Turn Photos Into a 3D Model: How Many, and Why Video Is Easier', crumb: 'Photos to 3D model', desc: 'How many photos a 3D model takes, how much they should overlap, why a video is the easier way to take them, and why one photo is never enough for a true scan.',
    h1: 'How to turn photos into a 3D model', more: ['video-to-3d-model', 'figurine-from-a-photo', 'how-to-film'], html: `
    <p class="lede">A true 3D model needs dozens of overlapping photos, taken walking all the way round one thing. The easy way to take them is to film: a video is hundreds of photos, and splatify picks the sharpest ones for you. It takes one video, not separate photos.</p>
    <h2>How to take photos, for software that wants them</h2>
    <ol><li><b>Step sideways, then shoot.</b> Each photo should share most of its view with the one before. If you’d struggle to spot five of the same things in both, the step was too big.</li>
    <li><b>Go all the way round.</b> One ring of about 30 photos level with it, another from above, and another from lower down.</li>
    <li><b>Don’t change the zoom or lens.</b> Every photo should come from the same camera at the same setting.</li>
    <li><b>Keep the light the same.</b> No flash: its shadows jump about with you.</li>
    <li><b>Leave the background in.</b> Shelves, grass and patterned tables help the software work out where you stood.</li></ol>
    <h2>Photos or video?</h2>
    <table><thead><tr><th></th><th>Photos</th><th>Video</th></tr></thead><tbody><tr><td>Sharpness</td><td>Better, especially from a real camera</td><td>Softer, more so in dim light</td></tr><tr><td>Easy to get right</td><td>Harder: gaps are easy to leave</td><td>Easier: it can’t skip a step</td></tr><tr><td>Best for</td><td>Things that won’t move at all</td><td>People, and first tries</td></tr><tr><td>In splatify</td><td>Not taken</td><td>Made on a computer or a recent iPhone</td></tr></tbody></table>
    <p>For a person, use video. Few people can hold still while someone takes ninety photos.</p>
    ${start('Choose a video')}
    <h2>Can one photo become a 3D model?</h2>
    <p>Not a true one. A photo doesn’t contain the back of anything. Some tools guess the rest with AI, and the guess can look convincing, but it’s invented. That may be fine for a game prop. It isn’t for a person you know, or a part that has to fit. More on that in <a href="/figurine-from-a-photo">one photo or a scan</a>.</p>
    <h2>Questions</h2>`, faq: [
      ['Is this photogrammetry?', 'It starts the same way: working out where each picture was taken from. Then, where photogrammetry builds a surface directly, splatify trains a Gaussian splat and makes the surface from that.'],
      ['Can I mix photos from two cameras?', 'It’s better not to. Each camera bends the picture a little differently, and the photos are treated as coming from one.'],
      ['Is my video uploaded?', 'Pictures from it pass through splatify’s storage so a run can carry on after a closed tab, and are deleted once the scan is made, except a few kept with it for its 3D model. If you’re signed in, the video can be kept with your account too, so the scan can be remade. The work itself is done by your own device.']] },

  { path: '3d-scan-a-person', group: 'Making a scan', title: 'How to 3D Scan a Person With an iPhone, No LiDAR Needed', crumb: 'Scan a person', desc: 'Scan a whole person in 3D with an ordinary phone video. Any iPhone works, with or without LiDAR. How to pose, walk and light it so the face comes out sharp.',
    h1: 'How to 3D scan a person with your phone', more: ['how-to-film', '3d-print-yourself', 'figurines'], html: `
    <p class="lede">You don’t need a scanner, a booth or a phone with LiDAR. You need someone who can stand still for a minute, and a slow video of them from every side.</p>
    <h2>Do you need LiDAR?</h2>
    <p>No. The LiDAR sensor on iPhone Pro models measures distance quickly, which is handy for rooms. A face is made of details much finer than it can pick out. Those come from the camera, so an iPhone without LiDAR scans a person just as well here. splatify never uses the sensor.</p>
    <h2>Getting them ready</h2>
    <ul><li><b>Give them something to stare at.</b> Eyes and head drift without it, and the face is the first thing to blur.</li><li><b>A pose they can hold.</b> Weight on both feet. Arms a little away from the body, or hands in pockets.</li><li><b>Clothes with some texture.</b> Denim, knits and prints scan well. Plain black and shiny fabric don’t.</li><li><b>Hair tied or settled,</b> and no wind.</li><li><b>Glasses are fine.</b> The frames come out; the lenses may look a little cloudy.</li></ul>
    <h2>Filming</h2>
    <ol><li>Stand about two big steps away, with them head to toe in the picture.</li><li>Walk one slow lap at eye level.</li><li>Walk a second with the phone held high and tilted down. It’s the only one that sees the top of the head.</li><li>Walk a third, low and tilted up, for the chin and under the arms.</li></ol>
    <p>The <a href="/how-to-film">filming guide</a> covers light, backgrounds and fixing a scan that came out rough.</p>
    <h2>Make it on a computer if you can</h2>
    <p>A recent iPhone can make the whole scan by itself, but it has less memory to work with, and a face can come out soft or doubled. For people, film on the phone and choose <b>Another device</b>: you get a link to open on a computer with Chrome or Edge.</p>
    ${start('Scan someone')}
    <h2>Ask first</h2>
    <p>A scan is a likeness of someone, from every angle. Get their OK before you film and before you share the link. For a child, that’s a parent’s or guardian’s call.</p>
    <h2>Questions</h2>`, faq: [
      ['Can I scan myself?', 'You need someone else to walk round you with the phone. Turning on the spot in front of a still camera doesn’t work, because the background stays put while you move.'],
      ['How long do they have to stand still?', 'About a minute, for three laps. Blinking and breathing are fine. Turning the head isn’t.'],
      ['Can I scan two people together?', 'You can try, but it’s made for one person at a time. Both have to hold still, and places where they touch come out joined.'],
      ['Can I scan a sitting person?', 'You can try. Standing is what we’ve tested, and a chair hides parts of the legs and back, so expect those to be rougher.']] },

  { path: '3d-scan-in-browser', group: 'Making a scan', title: 'Free 3D Scanner Online: Scan in Your Browser, No App', crumb: '3D scan in a browser', desc: 'A free 3D scanner that runs in your browser. No app, no account, no watermark. What it can scan, what it can’t, and which phones and computers it works on.',
    h1: 'A free 3D scanner that runs in your browser', more: ['on-device', 'best-gaussian-splatting-apps', 'video-to-3d-model'], html: `
    <p class="lede">splatify is a website, not an app. Open it, give it a video, and your own phone or computer makes the 3D scan. There’s no account to make and no limit on how many you make.</p>
    ${start()}
    <h2>How can it be free?</h2>
    <p>Most scanning services send your video to rented graphics cards, and those cost money by the minute. That’s why they have credits, queues and monthly plans. splatify has your own device do the heavy part, using WebGPU, the way web pages reach a graphics chip. There’s little to pay for, so there’s nothing to charge you.</p>
    <h2>Will it work on yours?</h2>
    <table><thead><tr><th>What you have</th><th>What it can do</th></tr></thead><tbody><tr><td>Windows, Mac or Linux computer with Chrome or Edge</td><td>Everything, at the best quality</td></tr><tr><td>Recent iPhone with Safari</td><td>Film and make scans, with less detail</td></tr><tr><td>Android phone or older iPhone</td><td>Film, then open a link on a computer to make it. Some Android phones may manage it alone, but we haven’t tested that.</td></tr><tr><td>The browser inside Instagram or TikTok</td><td>Choose “Open in browser” first</td></tr></tbody></table>
    <h2>Good things to scan first</h2>
    <p>A shoe, a teddy, a plant pot, a statue, a loaf of bread. Anything matt, with some pattern, that you can walk round. Put it on a stool in the middle of a room so there’s space on all sides.</p>
    <h2>What it can’t scan well</h2>
    <ul><li>Glass, mirrors, chrome and wet surfaces</li><li>Anything that moves during the video</li><li>Plain white or black things with no marks at all</li><li>Very thin things, such as wires</li></ul>
    <p>It also isn’t a measuring tool. A video has no sense of size, so don’t use it for parts that must fit to a fraction of a millimetre.</p>
    <h2>Questions</h2>`, faq: [
      ['Is there a watermark?', 'No. You can download the scan and its 3D models with nothing added.'],
      ['Do I have to sign in?', 'No. Signing in is optional: it keeps your list of scans on all your devices.'],
      ['Can I close the tab?', 'On the device that’s making the scan, keep it open with the screen on. If it does get closed, it carries on when you open splatify again.']] },

  { path: '3d-print-yourself', group: 'Printing and figurines', title: '3D Print Yourself: From a Phone Video to a Mini You', crumb: '3D print yourself', desc: 'How to 3D print a person: film them, make the scan, pick a size, and choose between colour and one-colour printing. What survives at 5, 10 and 15 cm tall.',
    h1: 'How to 3D print yourself', more: ['3d-scan-a-person', 'best-file-for-3d-printing', 'figurines'], html: `
    <p class="lede">Have a friend film you for a minute, turn the video into a model, and print it at home or send the file to a printing service. The whole thing takes an evening, and most of that is waiting.</p>
    <figure><img src="/media/figurine-sides.jpg" width="1400" height="980" alt="A 3D model of a man in a hoodie and jeans, shown from the front, the side and the back" loading="lazy"><figcaption>A printable model made from a phone video, from three sides. This is the model, not a photo of a print.</figcaption></figure>
    <h2>From video to print</h2>
    <ol><li><b>Film.</b> You stand still; your friend walks three slow laps. See <a href="/3d-scan-a-person">how to scan a person</a>.</li><li><b>Make the scan</b> on a computer, for the sharpest face.</li><li><b>Open “3D model and printing”</b> and set the height.</li><li><b>Choose a stand</b> if the feet look small. People are tall and narrow, and tip over easily.</li><li><b>Download</b> the 3MF for colour, or the STL for one colour.</li></ol>
    ${start('Start with a scan')}
    <h2>How big should it be?</h2>
    <table><thead><tr><th>Height</th><th>What to expect</th></tr></thead><tbody><tr><td>5 cm</td><td>Pose and clothes. Don’t count on the face.</td></tr><tr><td>10 cm</td><td>The head is about 14 mm tall, so the face is there but small. Fingers and glasses are delicate.</td></tr><tr><td>15 cm and up</td><td>More of the face survives. Costs more, as it uses far more material.</td></tr></tbody></table>
    <p>A model twice as tall has eight times the volume. Hollow printing saves a lot of that, and splatify can hollow the model for you.</p>
    <h2>Which kind of printer?</h2>
    <ul><li><b>Full colour.</b> Prints the photo texture in the material. This is what makes it look like you, and it’s mostly done by printing services.</li><li><b>Resin, one colour.</b> Very fine detail, like a small statue. Good for painting.</li><li><b>Filament, one colour.</b> The cheap home kind. Go for 15 cm or more, with supports under the arms and chin.</li></ul>
    <h2>Without a printer</h2>
    <p>Any service that takes a 3MF or STL can print the file. We’re also setting up our own <a href="/figurines">full-colour figurines</a>, made from your scan.</p>
    <h2>Questions</h2>`, faq: [
      ['Is it free?', 'The scan and the files are. You pay for the printing, or your own material.'],
      ['Can I pose the model afterwards?', 'Yes, for one person standing with their arms away from the body. splatify’s Pose page lets you bend the arms and legs, then download the result to print.'],
      ['Why does my print’s face look flat in one colour?', 'On a colour scan, eyes, brows and lips are mostly colour, not shape. Print bigger, or paint it.']] },

  { path: 'figurine-from-a-photo', group: 'Printing and figurines', title: '3D Figurine From a Photo, or From a Scan? What’s Different', crumb: 'One photo or a scan', desc: 'Figurines made from one photo have a guessed back and sides. Ones from a scan are copied from all round. How to tell which a shop makes, and which to choose.',
    h1: 'A figurine from one photo, or from a scan?', more: ['figurines', '3d-print-yourself', 'figurine-gift'], html: `
    <p class="lede">A photo shows one side of a person. A figurine has all of them. So anything made from a single photo is part likeness, part guesswork, and it helps to know that before you pay.</p>
    <h2>The three ways they’re made</h2>
    <table><thead><tr><th></th><th>From one photo</th><th>Sculpted by an artist</th><th>From a 3D scan</th></tr></thead><tbody><tr><td>What you send</td><td>A picture</td><td>Several pictures</td><td>A video, or a visit to a studio</td></tr><tr><td>Back and sides</td><td>Invented, usually by AI</td><td>Worked out by the artist</td><td>Copied from what was filmed</td></tr><tr><td>The look</td><td>Smooth, often toy-like</td><td>Their style</td><td>The real person, creases and all</td></tr><tr><td>Works for someone who’s died</td><td>Yes</td><td>Yes</td><td>Only if they were filmed all round</td></tr></tbody></table>
    <h2>When a photo is the right choice</h2>
    <p>If a photo is all there is, a figurine from one can still mean a lot. An artist who works from several pictures will usually get closer than software given one. And if you want a cartoon or a bobblehead, exactness isn’t the point.</p>
    <h2>When a scan is</h2>
    <p>If the person can stand in front of you for a minute, scan them. You get how they stand, the back of their haircut, the real fold of their jacket. Nothing has to be made up.</p>
    <figure><img src="/media/figurine-sides.jpg" width="1400" height="980" alt="One figurine model from the front, side and back, with a shark face printed on the back of the hood" loading="lazy"><figcaption>From a video: there’s a shark on the back of the hood. No photo from the front would have told you.</figcaption></figure>
    <h2>What to ask a shop before you order</h2>
    <ul><li>Will I see the finished model, from all sides, before it’s printed?</li><li>Is it made from my pictures only, or does software fill in the rest?</li><li>Is the colour printed in, or painted on?</li><li>What happens if it arrives broken?</li><li>What do you do with my photos afterwards?</li></ul>
    <p>splatify makes <a href="/figurines">figurines from a scan</a>: you film, and turn the model round on screen before deciding.</p>
    <p><a class="btn big primary" href="/figurines">See figurines from a video</a></p>
    <h2>Questions</h2>`, faq: [
      ['Can splatify use an old photo?', 'No. It needs a video, taken while moving round someone who’s holding still.'],
      ['Can it use an old video?', 'Sometimes. If whoever filmed it walked most of the way round and the person barely moved, it’s worth a try, and trying is free.']] },

  { path: 'figurine-gift', group: 'Printing and figurines', title: 'A 3D Figurine of Someone as a Gift: How to Plan It', crumb: 'Figurines as gifts', desc: 'Planning a 3D figurine of a child, couple, graduate or grandparent as a gift: who to film, when to film them, what to wear, and how to keep it a surprise.',
    h1: 'Giving a figurine of someone as a gift', more: ['figurines', 'figurine-from-a-photo', '3d-scan-a-person'], html: `
    <p class="lede">The hard part of this gift isn’t the printing. It’s getting the person to stand still for a minute on the right day. Film early: the scan keeps, and you can decide what to do with it later.</p>
    __SHOP__
    <h2>Occasions that suit it</h2>
    <ul><li><b>A child, every year.</b> Same pose, same spot. A row of them says more than a height chart.</li><li><b>A wedding.</b> Film the couple in their clothes before the meal, outdoors, in shade.</li><li><b>A graduation or a last match.</b> Gown or kit on, two minutes after the photos.</li><li><b>A grandparent.</b> Standing with a hand on a chair back is steadier, and looks like them.</li><li><b>A baby bump,</b> in a fitted top. Loose clothes hide the shape.</li></ul>
    <h2>Keeping it a surprise</h2>
    <p>They do have to be filmed, and they should know that a scan is being made of them. “I’m trying out a 3D scanner, stand there a minute” is true and gives nothing away about the gift. For a child, ask their parent.</p>
    <h2>On the day</h2>
    <ol><li>Pick the spot first: shade or soft light, space to walk all round, trees or a hedge behind.</li><li>Show them what to look at, and ask them to hold it.</li><li>Film three slow laps: level, high, low.</li><li><b>Film it twice.</b> The second costs you a minute, and one of them will be better.</li><li>Check the video before anyone changes clothes.</li></ol>
    <p>Full advice: <a href="/how-to-film">how to film someone for a 3D scan</a>.</p>
    ${start('Make the scan now')}
    <h2>Other ways to give it</h2>
    <p>The scan has its own link, which opens on any phone and can be turned round with a finger. It can also be downloaded as a file for a <a href="/3d-print-yourself">printer at home</a> or a printing service near you.</p>
    <h2>Questions</h2>`, faq: [
      ['How long does it take?', 'Filming takes a minute or two, and the scan often 15 to 30 minutes. Printing and posting full-colour figurines generally takes weeks, not days, whoever makes them, so leave plenty of time before a birthday.'],
      ['Can it include a pet?', 'Only if the pet stays still for the whole video. Asleep is best.'],
      ['Can I use a scan I made months ago?', 'Yes. Scans stay until you delete them. Sign in, or keep the link, so you can find it again.']] },

  { path: 'best-file-for-3d-printing', group: 'Printing and figurines', title: '3MF, STL, OBJ or GLB? The Best File for 3D Printing', crumb: '3MF, STL, OBJ or GLB', desc: 'Which 3D file to use for printing in colour, printing in one colour, Blender, games, or AR on an iPhone. What each one keeps, and what it throws away.',
    h1: '3MF, STL, OBJ or GLB: which file do you need?', more: ['video-to-3d-model', '3d-print-yourself', 'open-gaussian-splat-ply'], html: `
    <p class="lede">To print in colour, use 3MF. To print in one colour, STL is fine. For anything on a screen, use GLB, or USDZ on Apple devices. The difference is what each file remembers besides the shape.</p>
    <table><thead><tr><th>File</th><th>Shape</th><th>Colour</th><th>Real size</th><th>Use it for</th></tr></thead><tbody><tr><td>3MF</td><td>Yes</td><td>Yes</td><td>Yes</td><td>Printing, above all in colour</td></tr><tr><td>STL</td><td>Yes</td><td>No</td><td>No units</td><td>Printing in one colour, anywhere</td></tr><tr><td>OBJ</td><td>Yes</td><td>In extra files</td><td>No units</td><td>Older 3D software</td></tr><tr><td>GLB</td><td>Yes</td><td>Yes</td><td>Metres</td><td>Blender, games, web pages</td></tr><tr><td>USDZ</td><td>Yes</td><td>Yes</td><td>Yes</td><td>AR on iPhone and iPad</td></tr></tbody></table>
    <h2>Why STL has no colour</h2>
    <p>STL dates from the 1980s. It’s a plain list of triangles. That’s why every printer program can read it, and also why your scan turns grey. It doesn’t say whether a “100” means millimetres or inches either, so if a print comes out 25 times too small, the units were misread.</p>
    <h2>Why OBJ arrives as a zip</h2>
    <p>An OBJ holds the shape and points to a second file for materials, which points to a picture for the colour. Lose one, or rename it, and the colours go. Keep all three in the same folder.</p>
    <h2>Will it actually print?</h2>
    <p>A model can look perfect and still be unprintable: it needs to be one closed skin, with no gaps and nothing floating. When you open “3D model and printing” in splatify, it’s made as one closed piece, and the page checks for open edges, loose parts and thin spots and tells you what it found.</p>
    ${start('Make a printable scan')}
    <h2>Questions</h2>`, faq: [
      ['Which format does Blender open?', 'All of these except that 3MF needs an add-on. GLB is the least trouble, because the colours are inside it.'],
      ['Can I print a PLY file?', 'It depends which kind. PLY can hold a normal model, which prints. It can also hold a Gaussian splat, which is a cloud of soft blobs and doesn’t.'],
      ['Can I turn an STL back into colour?', 'No. The colour was never in the file. Download the scan again as a 3MF or GLB.']] },

  { path: 'open-gaussian-splat-ply', group: 'Understanding splats', title: 'How to Open a Gaussian Splat PLY File (Free Viewers)', crumb: 'Open a splat PLY', desc: 'Why a Gaussian splat .ply looks like scattered dots in Blender or MeshLab, which free viewers show it properly, and how to share or print one.',
    h1: 'How to open a Gaussian splat .ply file', more: ['gaussian-splats', 'best-file-for-3d-printing', 'embed-3d-scan'], html: `
    <p class="lede">Open it in a viewer made for splats, such as SuperSplat, which is free and runs in the browser. In ordinary 3D software a splat file shows up as a cloud of grey dots, and nothing is wrong with it.</p>
    <h2>Why it looks broken</h2>
    <p>“PLY” is a container, like a zip. It can hold a solid model, a set of points, or a splat. A splat stores hundreds of thousands of blobs, each with a place, a size, a direction, a colour and how see-through it is. A program that doesn’t know about splats reads the places and ignores the rest, so you get dots.</p>
    <h2>Open it in three steps</h2>
    <ol><li>Go to <a href="https://superspl.at/editor" rel="noopener">superspl.at/editor</a> in Chrome or Edge on a computer.</li><li>Drag the .ply file onto the page.</li><li>Drag to turn it. If it’s upside down, rotate it there and export it again.</li></ol>
    <p>SuperSplat is made by PlayCanvas, not by us. It can also trim stray blobs and save smaller files.</p>
    <h2>Normal and compressed PLY</h2>
    <p>A normal splat PLY is big: often hundreds of megabytes. There’s a compressed kind that’s several times smaller and looks nearly the same. splatify’s downloads are the compressed kind. SuperSplat reads both. If some other program refuses yours, open it in SuperSplat and export a normal PLY.</p>
    <h2>Other splat files you’ll meet</h2>
    <table><thead><tr><th>File</th><th>What it is</th></tr></thead><tbody><tr><td>.ply</td><td>The original, and the most widely read</td></tr><tr><td>.splat</td><td>A simple, smaller format from early web viewers</td></tr><tr><td>.spz</td><td>A much smaller, open format from Niantic, the makers of Scaniverse</td></tr><tr><td>.sog</td><td>A very small format for the web, from PlayCanvas</td></tr></tbody></table>
    <h2>If you need a solid model</h2>
    <p>A splat can’t be printed or used as a normal game object, because it has no surface. A scan made in splatify can be turned into one on its “3D model and printing” page. splatify doesn’t open splats made elsewhere.</p>
    ${start('Make your own splat')}
    <h2>Questions</h2>`, faq: [
      ['Can Blender open a Gaussian splat?', 'Not as a splat by itself: it shows the points. There are add-ons that draw splats in Blender. To work with a scan as an ordinary object, use a GLB model of it.'],
      ['How do I send a splat to someone who has no viewer?', 'Send a link instead of the file. Every scan made in splatify has one that opens in a normal browser.']] },

  { path: 'gaussian-splatting-vs-photogrammetry', group: 'Understanding splats', title: 'Gaussian Splatting vs Photogrammetry: Which Should You Use?', crumb: 'Splats or photogrammetry', desc: 'Both turn photos into 3D. Gaussian splats look more real; photogrammetry gives a solid surface. How they differ for hair, glass, printing, measuring and games.',
    h1: 'Gaussian splatting or photogrammetry?', more: ['gaussian-splats', 'photos-to-3d-model', 'best-gaussian-splatting-apps'], html: `
    <p class="lede">If you want to look at it, use a splat. If you want to print it, measure it or edit it, you need a surface, which is what photogrammetry makes. You can also start with a splat and make the surface from that.</p>
    <h2>The same start, then a fork</h2>
    <p>Both begin with overlapping photos and work out where each was taken. <b>Photogrammetry</b> then measures points on the surface, joins them into triangles, and paints the photos on. <b>Gaussian splatting</b> fills the space with soft coloured blobs and adjusts them, thousands of times over, until they look like the photos from every side.</p>
    <h2>Side by side</h2>
    <table><thead><tr><th></th><th>Gaussian splat</th><th>Photogrammetry</th></tr></thead><tbody><tr><td>Hair, fur, leaves</td><td>Good</td><td>Clumps or holes</td></tr><tr><td>Shiny things</td><td>Often look right from where you filmed</td><td>Lumps and holes</td></tr><tr><td>Plain walls</td><td>Look fine, but may be hazy up close</td><td>Often missing</td></tr><tr><td>3D printing</td><td>Needs turning into a surface first</td><td>Yes, after repairs</td></tr><tr><td>Measuring</td><td>Not by itself</td><td>Yes, with a known length</td></tr><tr><td>Editing in 3D software</td><td>Limited</td><td>Full</td></tr><tr><td>Moving the light</td><td>No, the light is baked in</td><td>Partly</td></tr></tbody></table>
    <h2>Which to choose</h2>
    <ul><li><b>A memory of a person or place:</b> a splat.</li><li><b>A spare part that has to fit:</b> photogrammetry with a ruler in the shot, or better, callipers.</li><li><b>A figurine:</b> a surface with good colour. splatify gets there through a splat, plus a few of the original photos for the face.</li><li><b>A building survey:</b> photogrammetry or LiDAR, with software meant for it.</li></ul>
    <h2>How splatify does it</h2>
    <p>It trains the splat first, <a href="/on-device">on your own device</a>. If you ask for a 3D model, it works out the surface from the splat and colours it from that and your photos. So you keep both: the lifelike one to look at, and the solid one to print.</p>
    ${start('Try it on a video')}
    <h2>Questions</h2>`, faq: [
      ['Is Gaussian splatting more accurate?', 'It looks more accurate. As a shape, a splat can be centimetres out on plain surfaces and still look right, because it only has to match the pictures.'],
      ['Which is faster?', 'It depends on the settings and the machine. For a short video, either is usually minutes to an hour on a good computer.'],
      ['What about NeRF?', 'NeRF came first and works in a similar spirit, but is slow to draw. Splats took over for most uses because they can be turned round smoothly, even on a phone.']] },

  { path: 'best-gaussian-splatting-apps', group: 'Understanding splats', title: 'Gaussian Splatting Apps Compared: Free Plans and Limits', crumb: 'Splat apps compared', desc: 'splatify, Scaniverse, Polycam and KIRI Engine compared: what’s free, where the work is done, what you can export, and which suits you. Checked December 2026.',
    h1: 'Gaussian splatting apps compared', more: ['3d-scan-in-browser', 'on-device', 'gaussian-splatting-vs-photogrammetry'], html: `
    <p class="lede">We make splatify, so weigh this accordingly. The others are good, and for some jobs they’re the better choice. Prices and limits come from each maker’s own site on 14 December 2026, and they change often.</p>
    <table><thead><tr><th></th><th>splatify</th><th>Scaniverse</th><th>Polycam</th><th>KIRI Engine</th></tr></thead><tbody>
    <tr><td>Free plan</td><td>Everything, no limit</td><td>20,000 credits a month, about 10 minutes of phone capture</td><td>Limited captures</td><td>Photo and LiDAR scans, but not splats</td></tr>
    <tr><td>Cheapest paid plan</td><td>None</td><td>$20 a month</td><td>$150 a year or $30 a month</td><td>$79.99 a year</td></tr>
    <tr><td>Where it’s made</td><td>Your own device</td><td>With monthly processing credits; an older on-device mode remains</td><td>Not stated on its pricing page</td><td>Its servers</td></tr>
    <tr><td>What you install</td><td>Nothing</td><td>Phone app</td><td>Phone app</td><td>Phone app; also on the web</td></tr>
    <tr><td>Exports</td><td>Splat PLY; 3MF, STL, GLB, USDZ, OBJ models</td><td>FBX, SPZ, PLY</td><td>GLTF free; OBJ, FBX, DAE, USDZ, STL paid</td><td>OBJ, FBX, STL, GLB and others</td></tr></tbody></table>
    <p class="fine">Sources: <a href="https://www.nianticspatial.com/pricing" rel="noopener">Niantic Spatial</a>, <a href="https://poly.cam/pricing" rel="noopener">Polycam</a>, <a href="https://www.kiriengine.app/pricing" rel="noopener">KIRI Engine</a>.</p>
    <h2>Choose splatify if</h2>
    <p>You want to scan people or objects without paying or installing anything, you’d rather the work happened on your own device, or you want to print the result. The catch is time: your device does the work, so a scan often takes 15 to 30 minutes, and the best results need a computer.</p>
    <h2>Choose something else if</h2>
    <ul><li><b>You only have an Android phone,</b> and no computer. splatify is tested on computers and iPhones; on Android, count on it only for filming.</li><li><b>You scan whole sites</b> or use a 360° camera. Scaniverse’s plans are built for that.</li><li><b>You need floor plans</b> or work in a team. That’s Polycam’s Business plan.</li><li><b>You need editing-ready models,</b> with clean four-sided faces and separate material maps. KIRI Engine Pro makes those.</li><li><b>You want it in a minute or two.</b> A service with its own big graphics cards will usually beat your laptop.</li></ul>
    <p>Luma, which many older lists put first for splats, now presents itself as a maker of AI image and video tools.</p>
    ${start('Try splatify')}
    <h2>On a computer, without the web</h2>
    <p>If you’re happy installing software and have a good graphics card, Brush and Postshot train splats on your own machine and give you far more settings. They’re the right step up once you know you like this.</p>
    <h2>Questions</h2>`, faq: [
      ['Which Gaussian splatting app is completely free?', 'splatify has no paid plan. Scaniverse has a free plan with a monthly allowance. KIRI Engine’s free plan doesn’t include splats.'],
      ['Which one works without uploading the video?', 'splatify sends chosen frames through its storage so a run can resume, then deletes nearly all of them; the training is on your device. Scaniverse lists an older on-device mode. Check each maker’s privacy page if this matters to you.']] },

  { path: 'embed-3d-scan', group: 'Understanding splats', title: 'Put a 3D Scan on Your Website: Free Embed Code', crumb: 'Put one on your website', desc: 'Add a 3D scan visitors can turn round to any website, shop or portfolio. Copy one piece of code from your scan. Free, and it loads only when someone presses play.',
    h1: 'Put a 3D scan on your website', more: ['3d-scan-in-browser', 'video-to-3d-model', 'gaussian-splats'], html: `
    <p class="lede">Every scan you make in splatify can be shown on your own site, in a frame people can turn round. Copy the code, paste it in, done. This is one, working:</p>
    __DEMO__
    <h2>How to add yours</h2>
    <ol><li>Make a scan, and open it on the device or account that made it.</li><li>Press <b>Put it on your website</b>. The code is copied.</li><li>Paste it where your site takes HTML.</li></ol>
    <table><thead><tr><th>Your site</th><th>Where to paste it</th></tr></thead><tbody><tr><td>WordPress</td><td>A “Custom HTML” block</td></tr><tr><td>Squarespace</td><td>A “Code” block</td></tr><tr><td>Shopify</td><td>A “Custom Liquid” section, or the description’s HTML view</td></tr><tr><td>Wix</td><td>“Embed HTML”</td></tr><tr><td>Your own HTML</td><td>Anywhere in the page</td></tr></tbody></table>
    <p>Some plans on these services don’t allow embedded code. To make the frame taller, change <code>height="480"</code>.</p>
    ${start('Make a scan to embed')}
    <h2>It won’t slow your page down</h2>
    <p>Until someone presses play, it’s only a picture. The viewer and the scan, often 10 to 15 MB, load after that.</p>
    <h2>Good uses</h2>
    <ul><li>Handmade and second-hand things, where buyers want to see the back</li><li>Sculpture and ceramics in a portfolio</li><li>Museum and school collections</li><li>A trophy, a cake, a restored chair</li></ul>
    <h2>Before you embed</h2>
    <p>Anyone who sees the page can open the scan, and anyone with its link can reach the few photos kept with it. Don’t embed a scan of a person without asking them. If you delete the scan, the frame on your site says it’s gone.</p>
    <h2>Questions</h2>`, faq: [
      ['Does it cost anything?', 'No, and there’s no limit on views.'],
      ['Can I remove “Made with splatify”?', 'The line under the frame is part of the code you paste, so you can. We’d be glad if you kept it: it’s how people find us.'],
      ['Does it work on phones?', 'Yes, on most recent ones. A very old phone may not manage the 3D, and shows a link instead.']] },
];
