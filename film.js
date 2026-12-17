'use strict';

// WorldVerse-Kitchen-Hold-1080p uses zero-based 60 fps frames. Keep the
// chapter rail and compact menu on the same cuts, grouped by demo.
const filmFPS = 60;
const filmChapters = [
  [210, 'continuous'],
  [648, 'routes-demo'],
  [1078, 'sparse'],
  [1327, 'flights'],
  [1576, 'angles'],
  [1954, 'drive'],
  [2173, 'bullet'],
  [2752, 'priors'],
  [3793, 'classroom'],
  [4219, 'long'],
  [5071, 'memory'],
  [5266, 'traverse'],
];

// All offsets below are relative to the start of this demo in the film.
function exploreScene(id, frame) {
  const select = (group, index) => {
    const choice = $(group).children[index];
    if (choice.getAttribute('aria-pressed') !== 'true') choice.click();
  };
  // Some film segments show several views at once. Open the first of those views.
  switch (id) {
    case 'continuous': select('paths', frame >= 219 ? 1 : 0); break;
    case 'routes-demo': select('routes', frame >= 215 ? 1 : 0); break;
    case 'flights': select('flight-options', 0); break;
    case 'angles': select('objects', frame >= 189 ? 1 : 0); break;
    case 'bullet': select('actions', 0); break; // Kitchen
    case 'priors': {
      // Each prior plays for 240 frames, then dissolves for 24 frames.
      const prior = Math.min(3, Math.floor(frame / 264));
      select('methods', prior);
      timelines['prior-video'].seek(Math.min(38, Math.floor((frame - prior * 264) * 39 / 240)));
      break;
    }
    case 'classroom': select('targets', clamp(Math.floor((frame - 18) / 78), 0, 3)); break;
    case 'long': {
      const loop = frame < 480 ? 0 : frame < 720 ? 1 : 2;
      const elapsed = frame - [0, 480, 720][loop];
      const pose = Math.min(400, Math.round(400 * elapsed / [479, 239, 119][loop]));
      timelines['ar-video'].seek(401 * loop + pose);
      break;
    }
    case 'memory': timelines['memory-video'].seek(72); break;
    // The film includes the full route. Seek clamps its tail to the last demo pose.
    case 'traverse': timelines['travel-video'].seek(Math.round(frame * (stages.portals.route.length-1) / 360)); break;
  }
  // Skip intervening sections so their videos are not requested during the jump.
  const section = $(id);
  const heading = section.querySelector('h2');
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
  section.scrollIntoView({block:'start', behavior:'instant'});
  // On a short display the camera panel can push the entire movie below the fold.
  const output = section.querySelector('video, .generated, .anchor-pair')?.getBoundingClientRect();
  if (output && output.top > innerHeight * .62) {
    const delta = Math.min(output.top - 125, output.bottom - innerHeight + 12);
    if (delta > 0) scrollBy({top:delta, behavior:'instant'});
  }
  if (location.hash !== '#' + id) history.pushState(null, '', '#' + id);
}

function setupFilm(video) {
  const jump = $('film-demo');
  const strip = document.createElement('div');
  strip.className = 'film-chapters';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Jump to a Film Chapter');
  const compact = document.createElement('select');
  compact.setAttribute('aria-label', 'Jump to a Film Chapter');
  compact.add(new Option('Chapters', '0'));
  const title = $('viewer-title');
  title.replaceChildren(document.querySelector('#topbar .word').cloneNode(true), compact);
  viewer.classList.add('film-mode');
  jump.hidden = false;
  $('stage').append(strip);

  function seek(seconds) {
    video.currentTime = seconds;
    video.play().catch(() => {}); // Native playback controls stay available.
  }
  compact.onchange = () => seek(+compact.value);
  filmChapters.forEach(([start, id], i) => {
    const time = start / filmFPS;
    const stamp = Math.floor(Math.round(time) / 60) + ':' + String(Math.round(time) % 60).padStart(2, '0');
    const [input,output] = chapterTitle(id,true);
    const name = input + ' · ' + output;
    const b = document.createElement('button');
    b.type = 'button';
    b.title = name;
    b.setAttribute('aria-label', stamp + '  ' + name);
    const thumb = document.createElement('span');
    thumb.className = 'chapter-thumb';
    thumb.style.backgroundPosition = (i % 4) * 100 / 3 + '% ' + Math.floor(i / 4) * 50 + '%';
    const clock = document.createElement('small');
    clock.textContent = stamp;
    thumb.append(clock);
    const source = document.createElement('span');
    source.className = 'chapter-input';
    source.textContent = id === 'traverse' ? 'Any Views' : input;
    const result = document.createElement('span');
    result.className = 'chapter-output';
    result.textContent = output;
    b.append(thumb, source, result);
    b.onclick = () => seek(time);
    strip.append(b);
    compact.add(new Option(stamp + '  ' + name, String(time)));
  });

  const currentFrame = () => Math.floor(video.currentTime * filmFPS + .001);
  const chapterAt = frame => filmChapters.findLastIndex(([start]) => start <= frame);
  let active;
  function highlight() {
    const i = chapterAt(currentFrame());
    if (active === i) return;
    strip.children[active]?.removeAttribute('aria-current');
    active = i;
    compact.selectedIndex = i + 1;
    const b = strip.children[i];
    if (!b) return;
    b.setAttribute('aria-current','time');
    if (!strip.matches(':hover, :focus-within') && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({left:b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2, behavior:'instant'});
    }
  }
  video.addEventListener('timeupdate', highlight);
  video.addEventListener('seeking', highlight);
  highlight();
  jump.onclick = () => {
    const frame = currentFrame();
    const [start, id] = filmChapters[Math.max(0, chapterAt(frame))];
    video.pause();
    viewer.close();
    exploreScene(id, Math.max(0, frame - start));
  };
}
