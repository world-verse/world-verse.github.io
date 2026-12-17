'use strict';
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
