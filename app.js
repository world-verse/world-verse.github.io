'use strict';
// Keep the planet and letters at the same scale when the device font is wider.
// Transforms leave the measured layout widths unchanged, including after rotation.
if (window.ResizeObserver) {
  const heading = $('project-name');
  const word = heading.querySelector('.word');
  const fitTitle = new ResizeObserver(() => {
    const scale = Math.min(1, heading.clientWidth / Math.max(1, word.offsetWidth));
    word.style.setProperty('--word-fit', scale);
  });
  fitTitle.observe(heading);
  fitTitle.observe(word);
}

const menuOpen = (flag) => {
  $('topbar').classList.toggle('open', flag);
  $('menu').setAttribute('aria-expanded', flag);
};
$('menu').onclick = () => menuOpen(!$('topbar').classList.contains('open'));
document.addEventListener('click', (event) => {
  if (!event.target.closest('#menu')) menuOpen(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menuOpen(false);
});
const links = all('#nav a');
function updateNavigation() {
  const solid = scrollY > 56;
  $('topbar').classList.toggle('solid', solid);
  const bottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 5;
  const active = bottom
    ? links.at(-1)
    : links.filter((link) => $(link.hash.slice(1)).getBoundingClientRect().top <= 115).pop();
  for (const link of links) {
    if (link === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', updateNavigation, { passive: true });
window.addEventListener('resize', updateNavigation);
updateNavigation();

for (const link of all('[data-link]')) {
  const dest = resources[link.dataset.link];
  link.href = dest || document.querySelector('link[rel="canonical"]').href;
  if (dest) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
}

// The counter writes a fixed-size SVG. Read just the three numbers from its
// isolated document so the footer can use the site's font and responsive layout.
const pageViews=$('page-views');
function displayVisits(counts){
  if(!Array.isArray(counts)||counts.length!==3||!counts.every(n=>Number.isSafeInteger(n)&&n>=0))return;
  all('strong',pageViews).forEach((value,i)=>value.textContent=counts[i].toLocaleString('en-US'));
  pageViews.hidden=false;
}
if(location.hostname==='world-verse.github.io' && /^\/(index\.html)?$/.test(location.pathname)){
  const counter=document.createElement('iframe');
  counter.hidden=true;
  counter.sandbox='allow-scripts';
  counter.srcdoc='<!doctype html><body>'+$('public-counter').innerHTML;
  pageViews.href='https://www.free-counters.org/stats/kp2k';
  pageViews.target='_blank';
  pageViews.rel='noopener noreferrer';
  window.addEventListener('message',function receive(event){
    if(event.source!==counter.contentWindow)return;
    displayVisits(event.data);
    window.removeEventListener('message',receive);
    counter.remove();
  });
  document.body.append(counter);
}else if(pageViews.dataset.previewCounts){
  pageViews.title='Local Preview Visits Only';
  displayVisits(pageViews.dataset.previewCounts.split(',').map(Number));
}

// These classic scripts share declarations. Fetch them together, preserving execution
// order and support for offline file:// previews without blocking the cover or film.
const demoArea = $('demos');
let demoLoad;
function loadDemos() {
  if (demoLoad) return demoLoad;
  demoObserver.disconnect();
  const files = $('demo-scripts').content.querySelectorAll('script');
  demoArea.setAttribute('aria-busy', 'true');
  demoLoad = Promise.all(Array.from(files, file => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.async = false;
    script.src = file.getAttribute('src');
    script.onload = resolve;
    script.onerror = () => reject(new Error('Failed to load ' + script.src));
    document.head.append(script);
  }))).then(() => true).catch(error => {
    console.warn('Demo scripts unavailable', error);
    const retry = document.createElement('button');
    retry.className = 'outline-link';
    retry.textContent = 'Reload demos';
    retry.onclick = () => location.reload();
    demoArea.prepend(retry);
    return false;
  }).finally(() => demoArea.removeAttribute('aria-busy'));
  return demoLoad;
}

const demoObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) loadDemos();
}, {rootMargin:'0px 0px -1px 0px'});
demoObserver.observe(demoArea);
$('nav').querySelector('a[href="#demos"]').addEventListener('click', loadDemos);
if (location.hash && demoArea.contains($(location.hash.slice(1)))) loadDemos();
