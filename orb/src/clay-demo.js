import { createOrb } from './orb.js';

// Dev page for the clay split: buttons fire the same events the brain sends over the WebSocket.
// ?t=SECONDS renders one deterministic frame (used for the screenshot strip): ?t=2.1&at=0.5 means "dispatch at 0.5 s,
// look at 2.1 s"; add &result=1.8 to send team_result at 1.8 s.
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('orb-canvas');
const useClay = () => document.getElementById('clay').checked;
let orb = createOrb(canvas, { clay: params.get('clay') !== '0' });
orb.setConnected(true);

if (params.has('t')) {
  orb.resize(window.innerWidth, window.innerHeight);
  const step = 1 / 60;
  const at = Number(params.get('at') ?? 0.5);
  const result = params.has('result') ? Number(params.get('result')) : null;
  const end = Number(params.get('t'));
  let sentDispatch = false;
  let sentResult = false;
  for (let t = 0; t <= end + 1e-9; t += step) {
    if (!sentDispatch && t >= at) { orb.triggerAnimation('team_dispatch'); sentDispatch = true; }
    if (result !== null && !sentResult && t >= result) { orb.triggerAnimation('team_result'); sentResult = true; }
    orb.setTime(t);
  }
  document.getElementById('bar').style.display = 'none';
  window.__done = true;
} else {
  document.getElementById('split').onclick = () => orb.triggerAnimation('team_dispatch');
  document.getElementById('merge').onclick = () => orb.triggerAnimation('team_result');
  document.getElementById('clay').onchange = () => { location.search = useClay() ? '' : '?clay=0'; };
  document.getElementById('clay').checked = params.get('clay') !== '0';
  window.addEventListener('resize', () => orb.resize(window.innerWidth, window.innerHeight));
  orb.resize(window.innerWidth, window.innerHeight);
  orb.setConnected(true);
  orb.animate();
}
