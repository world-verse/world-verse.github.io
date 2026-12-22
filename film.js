'use strict';

// WorldVerse-Q4-Stable-1080p uses zero-based 60 fps frames. Keep the
// chapter rail and progress ticks on the same cuts, grouped by demo.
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

function setupFilm() {
  const section = $('film'), player = $('film-player'), video = $('film-video');
  const play = $('film-play'), sound = $('film-sound'), screen = $('film-screen');
  const seek = $('film-seek'), time = $('film-time').firstElementChild, status = $('film-status');
  const strip = $('film-chapters'), menu = $('film-menu'), jump = $('film-demo');
  const start = filmChapters[0][0] / filmFPS;
  const stamp = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
  const frame = () => Math.floor(video.currentTime * filmFPS + .001);
  const current = () => filmChapters.findLastIndex(([n]) => n <= frame());
  const full = () => document.fullscreenElement === player || video.webkitDisplayingFullscreen;
  const saveData = navigator.connection?.saveData;
  let active = -1, inView = false, started = false, resume = false;
  let pinned = false, quietTimer, arrivalTimer, refresh = 0, animation = 0;
  let duration = +seek.max;

  function prepare() {
    if (video.src && !video.error) return;
    status.textContent = '';
    video.preload = 'metadata';
    setVideoSource(video, video.dataset.src);
  }
  // Setting currentTime on the cover made the browser pull video ranges before a scroll.
  function warmFilm() {
    if (!section.classList.contains('has-poster')) {
      section.classList.add('has-poster');
      if (!video.poster) video.poster = video.dataset.initial;
    }
    if (!started && !saveData && !reduced.matches && !document.hidden && !video.src) prepare();
  }

  function setIcon(button, id, label) {
    button.querySelector('use').setAttribute('href','#' + id);
    button.setAttribute('aria-label',label);
    button.title = label;
  }
  function volume() {
    player.classList.toggle('audible', !video.muted);
    setIcon(sound,video.muted ? 'volume-off' : 'volume-on',video.muted ? 'Turn sound on' : 'Mute');
  }
  function reveal() {
    player.classList.remove('quiet');
    clearTimeout(quietTimer);
    if (!animation && !video.paused) animateTrack();
    if (!video.paused && strip.hidden) {
      quietTimer = setTimeout(() => {
        if (strip.hidden && !video.paused && !seek.matches(':active')) player.classList.add('quiet');
      }, 2600);
    }
  }
  function centerChapter() {
    const button = strip.children[Math.max(0,active)];
    if (strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2;
    }
  }
  function chapters(open, pin = false) {
    pinned = open && pin;
    if (strip.hidden === !open) return;
    strip.hidden = !open;
    menu.setAttribute('aria-expanded', String(open));
    if (open) centerChapter();
    reveal();
  }
  function drawTrack(t) {
    seek.value = t;
    seek.style.setProperty('--track', t / duration * 100 + '%');
  }
  function animateTrack() {
    animation = 0;
    if (video.paused || player.classList.contains('quiet') || document.hidden) return;
    drawTrack(video.currentTime);
    animation = requestAnimationFrame(animateTrack);
  }
  function update() {
    const t = video.currentTime;
    const label = stamp(video.ended ? Math.round(duration) : Math.floor(t));
    if (time.textContent !== label) {
      time.textContent = label;
      seek.setAttribute('aria-valuetext', label + ' / ' + stamp(Math.round(duration)));
    }
    if (!animation || video.paused) drawTrack(t);
    const i = current();
    if (i === active) return;
    strip.children[active]?.removeAttribute('aria-current');
    active = i;
    strip.children[active]?.setAttribute('aria-current','time');
    if (!strip.hidden && !strip.matches(':hover, :focus-within')) centerChapter();
  }
  function playback() {
    const playing = !video.paused;
    player.classList.toggle('playing',playing);
    setIcon(play,playing ? 'pause' : 'play',playing ? 'Pause' : video.ended ? 'Replay' : 'Play');
    reveal();
    update();
  }
  function begin(at) {
    prepare();
    if (at !== undefined) video.currentTime = at;
    started = true;
    resume = true;
    video.play().catch(error => {
      if (error.name === 'AbortError') return;
      // A browser that prevents autoplay still has an explicit play button.
      resume = false;
      playback();
    });
  }
  function toggle() {
    if (video.paused) begin(video.ended ? 0 : started ? undefined : start);
    else {
      resume = false;
      video.pause();
    }
  }
  function toggleSound() {
    video.muted = !video.muted;
    if (!video.muted && !started) begin(start);
    reveal();
  }
  play.onclick = $('film-start').onclick = toggle;
  sound.onclick = toggleSound;
  video.addEventListener('volumechange', volume);
  for (const event of ['play','pause','ended']) video.addEventListener(event, playback);
  for (const event of ['timeupdate','seeking','seeked']) video.addEventListener(event, update);
  video.addEventListener('ended', () => { resume = false; });
  video.addEventListener('loadedmetadata', () => {
    duration = video.duration;
    seek.max = duration;
    time.nextElementSibling.textContent = ' / ' + stamp(Math.round(duration));
    update();
  });
  video.addEventListener('error', () => {
    resume = false;
    status.textContent = 'Film unavailable. Press play to retry.';
  });
  // Leave the matching poster visible and signal only a sustained stall.
  let bufferingTimer;
  video.addEventListener('waiting', () => {
    clearTimeout(bufferingTimer);
    bufferingTimer = setTimeout(() => {
      if (!video.paused && !video.error && video.readyState < 3 && !status.textContent) {
        status.textContent = 'Loading film…';
      }
    }, 1000);
  });
  for (const event of ['playing', 'pause', 'error', 'ended']) {
    video.addEventListener(event, () => {
      clearTimeout(bufferingTimer);
      if (event === 'playing' || status.textContent === 'Loading film…') status.textContent = '';
    });
  }
  seek.oninput = () => {
    const t = +seek.value;
    prepare();
    started = true;
    video.currentTime = t;
    reveal();
  };

  // The same chapter buttons support pointer, touch, keyboard and full screen.
  filmChapters.forEach(([first, id], i) => {
    const seconds = first / filmFPS;
    const [input,output] = chapterTitle(id,true);
    const name = input + ' · ' + output;
    const b = document.createElement('button');
    b.type = 'button';
    b.title = name;
    b.setAttribute('aria-label', stamp(Math.round(seconds)) + ' ' + name);
    const thumb = document.createElement('span');
    thumb.className = 'chapter-thumb';
    thumb.style.backgroundPosition = (i % 4) * 100 / 3 + '% ' + Math.floor(i / 4) * 50 + '%';
    const clock = document.createElement('small');
    clock.textContent = stamp(Math.round(seconds));
    thumb.append(clock);
    const source = document.createElement('span');
    source.className = 'chapter-input';
    source.textContent = id === 'traverse' ? 'Any Views' : input;
    const result = document.createElement('span');
    result.className = 'chapter-output';
    result.textContent = output;
    b.append(thumb, source, result);
    b.onclick = () => {
      chapters(false);
      begin(seconds);
      player.focus({preventScroll:true});
    };
    strip.append(b);
    const cut = document.createElement('i');
    cut.style.left = seconds / duration * 100 + '%';
    seek.parentElement.append(cut);
  });
  menu.onclick = e => {
    chapters(!pinned, true);
    if (pinned && !e.detail) strip.children[Math.max(active,0)].focus({preventScroll:true});
  };
  player.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    reveal();
    if (!pinned && !strip.matches(':focus-within') && !e.buttons) {
      const y = $('film-tools').getBoundingClientRect().top;
      chapters(e.clientY >= y - 10 || strip.contains(e.target));
    }
  });
  player.addEventListener('pointerleave', () => {
    if (!pinned && !strip.matches(':focus-within')) chapters(false);
  });
  player.addEventListener('focusout', e => {
    if (!player.contains(e.relatedTarget)) chapters(false);
  });
  let touch = false;
  video.onpointerdown = e => { touch = e.pointerType === 'touch'; };
  video.onclick = () => {
    if (!strip.hidden) chapters(false);
    else if (touch && player.classList.contains('quiet')) reveal();
    else toggle();
  };
  function fullscreen() {
    if (document.fullscreenElement === player) document.exitFullscreen();
    else if (player.requestFullscreen) player.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    else video.webkitEnterFullscreen?.();
  }
  if (!document.fullscreenEnabled && !video.webkitEnterFullscreen) screen.hidden = true;
  screen.onclick = fullscreen;
  document.addEventListener('fullscreenchange', () => {
    setIcon(screen,full() ? 'collapse' : 'expand',full() ? 'Exit full screen' : 'Full screen');
    reveal();
    layout();
  });
  player.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && !strip.hidden) {
      chapters(false);
      menu.focus({preventScroll:true});
      return;
    }
    if (e.target.closest('button')) return;
    if (e.key === ' ' || e.key === 'Enter') toggle();
    else if (e.key.toLowerCase() === 'm') toggleSound();
    else if (e.key.toLowerCase() === 'f') fullscreen();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      seek.value = clamp(video.currentTime + (e.key === 'ArrowLeft' ? -5 : 5), 0, duration);
      seek.oninput();
    } else return;
    e.preventDefault();
    reveal();
  });

  // A pause caused by scrolling can be resumed. A manual pause is sticky.
  function layout() {
    refresh = 0;
    const rect = video.getBoundingClientRect();
    const bounds = section.getBoundingClientRect();
    const revealRatio = clamp((innerHeight - rect.top) / (.53 * innerHeight), 0, 1);
    const home = $('home');
    const fade = clamp((innerHeight - bounds.top) / innerHeight, 0, 1);
    home.style.setProperty('--cover-fade', fade * .83);
    player.style.setProperty('--film-reveal', .5 + .5 * revealRatio);
    const visible = Math.min(rect.bottom,innerHeight) - Math.max(rect.top,66);
    const enough = visible >= rect.height * (inView ? .30 : .56);
    const show = !document.hidden && (full() || enough);
    if (show || (scrollY > 0 && bounds.top >= 0 && bounds.top < innerHeight)) warmFilm();
    if (show && arrivalTimer) { clearTimeout(arrivalTimer); arrivalTimer = 0; }
    if (inView === show && !(document.hidden && !video.paused)) return;
    inView = show;
    if (!show) {
      video.pause();
      // Let the browser stop buffering offscreen without losing the playback position.
      video.preload = 'none';
      chapters(false);
    } else if (resume && video.paused) begin();
    else if (!started && !reduced.matches && !saveData) begin(start);
  }
  function onScroll() {
    if (!refresh) refresh = requestAnimationFrame(layout);
  }
  window.addEventListener('scroll',onScroll,{passive:true});
  let portrait = innerHeight >= innerWidth;
  window.addEventListener('resize', () => {
    const next = innerHeight >= innerWidth;
    if (inView && portrait !== next && !full()) {
      section.scrollIntoView({block:'center',behavior:'instant'});
    }
    portrait = next;
    onScroll();
  });
  document.addEventListener('visibilitychange',layout);
  window.addEventListener('pageshow',layout);
  window.addEventListener('pagehide',() => { inView = false; video.pause(); });

  function goToFilm(event) {
    const behavior = reduced.matches ? 'instant' : 'smooth';
    const top = section.getBoundingClientRect().top + scrollY - 68;
    // Skip intermediate 3D sections when coming back via the fixed header.
    if (scrollY - top > 1.6 * innerHeight) scrollTo({top:top + 120,behavior:'instant'});
    section.scrollIntoView({block:'center',behavior});
    if (location.hash !== '#film') history.pushState(null,'','#film');
    if (!event.detail) player.focus({preventScroll:true});
  }
  for (const link of all('a[href="#film"]')) link.onclick = e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goToFilm(e);
  };
  document.querySelector('.film-link').onclick = event => {
    menuOpen(false);
    chapters(false);
    video.poster = video.dataset.poster;
    video.muted = false;
    // Keep playback synchronous with the gesture so browsers can enable sound.
    begin(0);
    goToFilm(event);
    clearTimeout(arrivalTimer);
    arrivalTimer = setTimeout(() => { if (!inView && !full()) video.pause(); }, 1600);
    reveal();
  };
  jump.onclick = async () => {
    const [first,id] = filmChapters[Math.max(0,current())];
    const offset = Math.max(0,frame() - first);
    video.pause();
    chapters(false);
    if (document.fullscreenElement === player) await document.exitFullscreen();
    jump.disabled = true;
    const prompt = setTimeout(() => {
      if (video.paused && inView) status.textContent = 'Loading demo…';
    }, 200);
    try {
      const ready = await loadDemos();
      // A second action while the scripts are in flight takes precedence.
      if (!video.paused || !inView) return;
      if (ready) exploreScene(id, offset);
      else status.textContent = 'Demos unavailable. Reload the page to retry.';
    } finally {
      clearTimeout(prompt);
      if (status.textContent === 'Loading demo…') status.textContent = '';
      jump.disabled = false;
    }
  };
  volume();
  layout();
}
setupFilm();
