// Lantern Skies — Dawn Courier
// A chase-view flight game: thread twelve golden lantern rings over a river
// valley at dawn, ride the wind, watch the stall, then bring the little
// courier plane home to the lit runway as dusk falls. One canvas, plain
// 2D projection, no libraries and no network requests.
//
// The course is a single valley run. Rings shrink as they go; the centre
// third of each ring is its "golden core" and pays a PERFECT bonus. Combo
// multiplies ring points and climbs the chime ladder. The landing is
// graded S/A/B/C on touchdown speed, centreline error and rings lit, and
// a PAPI-style light bar beside the threshold tells you if your approach
// angle is too high, too low, or just right.

import { SoundBank } from './audio.js';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const W = 1280, H = 720, HOR = 318, F = 620;
const TOTAL_RINGS = 12;
const COURSE = 13500;
const RUNWAY_Z = COURSE - 650;
const STALL_SPEED = 96;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const params = new URLSearchParams(location.search);
const scene = params.get('scene');
const demo = params.has('demo') || !!scene;
const sound = new SoundBank();

let keys = {};
let state = scene ? 'play' : 'title'; // title | play | paused | won | lost
let plane, rings, particles, clouds, birds, popups;
let score, combo, bestCombo, perfects, timer, wind, gust, shake;
let msg, msgT, tGlobal = 0, last = performance.now(), stallTick = 0;
let landingGrade = '', landingNote = '';
let best = 0;
try { best = Number(localStorage.getItem('lantern-skies-best') || 0); } catch (e) { best = 0; }

function makeRings() {
  const list = [];
  for (let i = 0; i < TOTAL_RINGS; i++) {
    const z = 800 + i * 900;
    // The first ring is dead ahead and generous: a new pilot should light
    // it within seconds and learn the loop by doing, not by reading.
    const x = i === 0 ? 0 : i === 1 ? 90 : Math.sin(i * 1.7) * 260 + (i % 3 - 1) * 90;
    const alt = i === 0 ? 260 : i === 1 ? 300 : 230 + ((i * 67) % 190);
    const r = i === 0 ? 78 : i < 3 ? 66 : 56;
    list.push({ z, x, alt, r, hit: false, missed: false, perfect: false, id: i + 1 });
  }
  return list;
}

function reset() {
  plane = { x: 0, alt: 260, z: 0, speed: 185, heading: 18, bank: 0, pitch: 0, throttle: 0.62 };
  rings = makeRings();
  particles = [];
  popups = [];
  clouds = [];
  birds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({ x: (Math.random() - 0.5) * 2600, alt: 430 + Math.random() * 260, z: Math.random() * COURSE, s: 0.7 + Math.random() * 1.5 });
  }
  for (let i = 0; i < 14; i++) {
    birds.push({ x: (Math.random() - 0.5) * 900, alt: 300 + Math.random() * 180, z: 600 + Math.random() * 9000, ph: Math.random() * 7 });
  }
  score = 0; combo = 0; bestCombo = 0; perfects = 0;
  timer = 0; wind = 0; gust = 0; shake = 0;
  msg = 'Fly through the golden rings — centre is PERFECT';
  msgT = 4.5;
  landingGrade = ''; landingNote = '';
  // Screenshot scenes (?scene=...) park the plane mid-course with a
  // representative score so each render shows a real moment of play.
  if (scene === 'rings') {
    plane.z = 1850; plane.x = rings[2].x * 0.6; plane.alt = rings[2].alt + 20;
    score = 2400; combo = 2; bestCombo = 2; perfects = 1;
    rings[0].hit = rings[1].hit = true; rings[0].perfect = true;
  }
  if (scene === 'dusk') {
    plane.z = 5200; score = 5200; combo = 4; bestCombo = 4; perfects = 2;
    rings.slice(0, 5).forEach(r => { r.hit = true; });
  }
  if (scene === 'landing') {
    plane.z = COURSE - 1750; plane.x = 40; plane.alt = 150; plane.speed = 132;
    plane.throttle = 0.3; score = 9800; combo = 5; bestCombo = 6; perfects = 3;
    rings.forEach(r => { r.hit = true; });
    msg = 'Line up with the runway — two white, two red';
    msgT = 9;
  }
  if (scene === 'won') {
    plane.z = COURSE - 760; plane.x = 6; plane.alt = 72; plane.speed = 118;
    score = 14250; combo = 6; bestCombo = 8; perfects = 4;
    rings.forEach(r => { r.hit = true; });
    state = 'won'; landingGrade = 'S';
    landingNote = 'Butter-smooth, dead centre, every lantern lit.';
  }
}
reset();

function start() {
  if (state === 'won' || state === 'lost') reset();
  state = 'play';
  sound.ensure();
}

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (state === 'title' && (k === 'enter' || k === ' ')) start();
  else if ((state === 'won' || state === 'lost') && (k === 'r' || k === 'enter')) start();
  else if (state === 'play' && k === 'r') { reset(); start(); }
  if ((k === 'p' || k === 'escape') && (state === 'play' || state === 'paused')) {
    state = state === 'play' ? 'paused' : 'play';
  }
  if (k === 'm') {
    const muted = sound.toggleMute();
    msg = muted ? 'Sound off' : 'Sound on';
    msgT = 1.6;
  }
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

let drag = null;
cv.addEventListener('pointerdown', e => {
  if (state === 'title' || state === 'won' || state === 'lost') start();
  drag = { x: e.clientX, y: e.clientY, steer: 0, climb: 0 };
});
cv.addEventListener('pointermove', e => {
  if (!drag) return;
  drag.steer = clamp((e.clientX - drag.x) / 90, -1, 1);
  drag.climb = clamp((drag.y - e.clientY) / 90, -1, 1);
});
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointercancel', () => { drag = null; });

function groundHeight(x, z) {
  const side = Math.max(0, (Math.abs(x) - 430) / 520);
  const rolling = Math.max(0, Math.sin(z * 0.0011 + x * 0.002)) * 18;
  return side * side * 260 + rolling * (Math.abs(x) > 430 ? 1 : 0.15);
}

function nextRing() {
  return rings.find(r => !r.hit && !r.missed && r.z > plane.z) || null;
}

function addPopup(text, x, alt, z, color) {
  popups.push({ text, x, alt, z, color, life: 1.6 });
}

function gradeLanding() {
  const lit = rings.filter(r => r.hit).length;
  const centre = Math.abs(plane.x);
  let points = lit * 6 + perfects * 4 + bestCombo * 2;
  points += plane.speed < 128 ? 22 : plane.speed < 152 ? 14 : 6;
  points += centre < 22 ? 22 : centre < 55 ? 13 : 5;
  points += timer < 95 ? 10 : timer < 125 ? 5 : 0;
  landingGrade = points >= 128 ? 'S' : points >= 104 ? 'A' : points >= 78 ? 'B' : 'C';
  landingNote =
    landingGrade === 'S' ? 'Butter-smooth, dead centre, every lantern lit.' :
    landingGrade === 'A' ? 'A courier-grade arrival — the valley approves.' :
    landingGrade === 'B' ? 'Down safely. A touch more centreline next time.' :
                           'Home, if a little firmly. The lanterns still burn.';
  return lit;
}

function finish(wonGame) {
  if (wonGame) {
    const lit = gradeLanding();
    score += Math.max(0, 3000 - Math.round(timer * 9)) + lit * 150 + perfects * 200;
    state = 'won';
    sound.touchdown(landingGrade);
  } else {
    state = 'lost';
    shake = 1;
    sound.crash();
  }
  if (score > best) {
    best = score;
    try { localStorage.setItem('lantern-skies-best', String(best)); } catch (e) { /* private mode */ }
  }
}

function update(dt) {
  tGlobal += dt;
  if (msgT > 0) msgT -= dt;
  shake = Math.max(0, shake - dt * 2);
  popups = popups.filter(p => (p.life -= dt) > 0);
  if (state !== 'play') return;
  timer += dt;
  // Wind breathes slowly; gusts arrive as short pushes with a warning puff
  // of particles so a shove never feels like the game cheating.
  wind = Math.sin(timer * 0.35) * 7;
  gust = Math.max(0, Math.sin(timer * 0.13 + 1.7) - 0.82) * 160;
  if (gust > 4 && Math.random() < 0.3) {
    particles.push({ x: plane.x - 260, alt: plane.alt + (Math.random() - 0.5) * 70, z: plane.z + 420, life: 0.9, hue: 200, streak: true });
  }

  const left = keys.arrowleft || keys.a, right = keys.arrowright || keys.d;
  const up = keys.arrowup || keys.w, down = keys.arrowdown || keys.s;
  let steer = (right ? 1 : 0) - (left ? 1 : 0);
  let climb = (up ? 1 : 0) - (down ? 1 : 0);
  if (drag && (drag.steer || drag.climb)) { steer = drag.steer; climb = drag.climb; }
  if (demo) {
    const target = nextRing() || { x: 0, alt: 120 };
    steer = clamp((target.x - plane.x) / 180, -1, 1);
    climb = clamp((target.alt - plane.alt) / 90, -1, 1);
  }

  plane.bank = lerp(plane.bank, steer * 0.72, dt * 4.2);
  plane.pitch = lerp(plane.pitch, climb * 0.55, dt * 3.4);
  if (keys.shift) plane.throttle = clamp(plane.throttle + dt * 0.45, 0, 1);
  if (keys.control) plane.throttle = clamp(plane.throttle - dt * 0.45, 0, 1);
  const boosting = !!keys[' '];
  const targetSpeed = 82 + plane.throttle * 178 - climb * 24 + (boosting ? 42 : 0);
  plane.speed = lerp(plane.speed, targetSpeed, dt * 0.75);
  plane.heading = (plane.heading + plane.bank * dt * 22 + 360) % 360;
  plane.x += Math.sin(plane.bank) * plane.speed * dt * 0.82 + (wind + gust) * dt;
  plane.alt += climb * (34 + plane.speed * 0.16) * dt;
  if (plane.speed < STALL_SPEED) {
    plane.alt -= (STALL_SPEED - plane.speed) * dt * 0.55; // stall sink
    stallTick -= dt;
    if (stallTick <= 0) { sound.stallBeep(); stallTick = 0.55; }
  }
  plane.alt = clamp(plane.alt, 0, 720);
  plane.x = clamp(plane.x, -980, 980);
  const prevZ = plane.z;
  plane.z += plane.speed * dt * 0.92;

  // Lantern trail streaming from the wingtips.
  if (Math.random() < 0.8) {
    particles.push({ x: plane.x + (Math.random() - 0.5) * 18, alt: plane.alt - 8, z: plane.z - 18, life: 1.4, hue: 38 + Math.random() * 18 });
  }
  if (boosting) {
    particles.push({ x: plane.x + (Math.random() - 0.5) * 60, alt: plane.alt + (Math.random() - 0.5) * 40, z: plane.z + 300, life: 0.35, hue: 45, streak: true });
  }
  particles = particles.filter(p => (p.life -= dt) > 0);

  for (const r of rings) {
    if (r.hit || r.missed || prevZ >= r.z || plane.z < r.z) continue;
    const d = Math.hypot(plane.x - r.x, plane.alt - r.alt);
    if (d < r.r) {
      r.hit = true;
      r.perfect = d < r.r / 3;
      combo++;
      bestCombo = Math.max(bestCombo, combo);
      if (r.perfect) perfects++;
      const pts = 500 + combo * 100 + Math.round((r.r - d) * 4) + (r.perfect ? 400 : 0);
      score += pts;
      msg = r.perfect
        ? '✦ PERFECT core! Ring ' + r.id + '  +' + pts
        : 'Ring ' + r.id + ' lit!  +' + pts + (combo > 1 ? '   combo ×' + combo : '');
      msgT = 2.6;
      addPopup('+' + pts, r.x, r.alt + r.r * 0.6, r.z, r.perfect ? '#ffe066' : '#ffdf8a');
      sound.ring(combo, r.perfect);
      for (let i = 0; i < 42; i++) {
        particles.push({ x: r.x + (Math.random() - 0.5) * 90, alt: r.alt + (Math.random() - 0.5) * 90, z: r.z, life: 1.1, hue: 42 });
      }
    } else {
      r.missed = true;
      combo = 0;
      msg = 'Ring ' + r.id + ' missed — the next lantern waits';
      msgT = 2.6;
      shake = Math.max(shake, 0.35);
      sound.miss();
    }
  }

  sound.setEngine(plane.throttle, plane.speed);

  const ground = groundHeight(plane.x, plane.z);
  if (plane.alt <= ground + 4) {
    const onRunway = plane.z > RUNWAY_Z && plane.z < COURSE + 260 && Math.abs(plane.x) < 95;
    if (onRunway && plane.speed < 178 && climb >= -0.2) finish(true);
    else finish(false);
  } else if (plane.z > COURSE + 500) {
    finish(Math.abs(plane.x) < 150 && plane.alt < 90);
  }
}

// ---------------------------------------------------------------- drawing

function project(x, alt, z) {
  const dz = z - plane.z;
  if (dz < 8) return null;
  const s = F / dz;
  return { x: W / 2 + (x - plane.x) * s, y: HOR + (plane.alt - alt) * s + plane.pitch * 46, s, dz };
}

function poly(pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The light itself is the clock: dawn gold at take-off, bright morning
// mid-course, and a violet dusk by the runway. t is course progress.
function skyPalette() {
  const t = clamp(plane.z / COURSE, 0, 1);
  if (scene === 'dusk') return { top: '#2b2a5e', mid: '#8c4a72', low: '#f2a65a', ground: '#5d5a4a', sunY: 150 };
  if (t < 0.45) return { top: '#79b7e8', mid: '#bfe3f2', low: '#ffe3ae', ground: '#87ad63', sunY: 118 };
  if (t < 0.78) return { top: '#6fa8dc', mid: '#c4d9ec', low: '#ffd9a0', ground: '#7d9c5c', sunY: 132 };
  return { top: '#3a3a6e', mid: '#9c5a7a', low: '#f7b267', ground: '#5f6248', sunY: 158 };
}

function drawSky() {
  const pal = skyPalette();
  const g = ctx.createLinearGradient(0, 0, 0, HOR + 80);
  g.addColorStop(0, pal.top);
  g.addColorStop(0.55, pal.mid);
  g.addColorStop(1, pal.low);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = pal.ground;
  ctx.fillRect(0, HOR, W, H - HOR);
  const sx = W * 0.72 - plane.bank * 30, sy = pal.sunY;
  const sg = ctx.createRadialGradient(sx, sy, 8, sx, sy, 200);
  sg.addColorStop(0, 'rgba(255,246,200,.98)');
  sg.addColorStop(0.18, 'rgba(255,214,130,.75)');
  sg.addColorStop(1, 'rgba(255,190,100,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(sx - 210, sy - 210, 420, 420);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sx, sy, 34, 0, 7); ctx.fill();
  // Early stars fade in as dusk deepens near the end of the course.
  const dusk = clamp((plane.z / COURSE - 0.72) / 0.28, 0, 1) || (scene === 'dusk' ? 0.8 : 0);
  if (dusk > 0) {
    ctx.fillStyle = 'rgba(255,250,230,' + (0.75 * dusk) + ')';
    for (let i = 0; i < 70; i++) {
      const x = (i * 173) % W, y = (i * 97) % 240;
      ctx.fillRect(x, y, i % 5 ? 2 : 3, i % 5 ? 2 : 3);
    }
  }
}

function drawMountains() {
  const layers = [
    { y: 318, h: 150, c: '#7d94b8', snow: '#eef6ff', off: 0.12, seed: 3 },
    { y: 326, h: 104, c: '#55708f', snow: '#dfeefc', off: 0.25, seed: 9 },
  ];
  for (const layer of layers) {
    const peakY = x => {
      const n = Math.sin((x + plane.z * layer.off * 0.14 + layer.seed * 90) * 0.011) * 0.5
        + Math.sin((x + layer.seed * 40) * 0.027) * 0.5;
      return layer.y - layer.h * (0.45 + 0.5 * Math.abs(n));
    };
    ctx.beginPath();
    ctx.moveTo(0, layer.y);
    for (let x = 0; x <= W; x += 64) ctx.lineTo(x, peakY(x));
    ctx.lineTo(W, layer.y);
    ctx.closePath();
    ctx.fillStyle = layer.c;
    ctx.fill();
    ctx.fillStyle = layer.snow;
    for (let x = 32; x < W; x += 128) {
      const py = peakY(x);
      ctx.beginPath();
      ctx.moveTo(x - 17, py + 20); ctx.lineTo(x, py); ctx.lineTo(x + 17, py + 20);
      ctx.lineTo(x + 6, py + 13); ctx.lineTo(x, py + 19); ctx.lineTo(x - 7, py + 12);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawTerrain() {
  const seg = 150;
  const start = Math.floor(plane.z / seg) * seg;
  const fieldCols = ['#79a85b', '#8fbc62', '#6d9c52', '#a9c46a', '#7fae67', '#c2b06a'];
  const dusk = clamp((plane.z / COURSE - 0.7) / 0.3, 0, 1);
  for (let z = start + seg * 26; z >= start; z -= seg) {
    const z2 = z + seg;
    const idx = Math.floor(z / seg);
    const a = project(-1500, 0, z), b = project(1500, 0, z);
    const c = project(1500, 0, z2), d = project(-1500, 0, z2);
    if (a && b && c && d) poly([a, b, c, d], fieldCols[Math.abs(idx) % fieldCols.length]);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x1 = side * (210 + k * 330), x2 = side * (210 + (k + 1) * 330);
        const p1 = project(x1, 2, z), p2 = project(x2, 2, z);
        const p3 = project(x2, 2, z2), p4 = project(x1, 2, z2);
        if (p1 && p2 && p3 && p4) {
          poly([p1, p2, p3, p4], fieldCols[Math.abs(idx + k + (side > 0 ? 2 : 0)) % fieldCols.length]);
        }
      }
    }
    // The river is the valley's handrail — follow it and you find home.
    const rx1 = Math.sin(z * 0.00085) * 190 - 40;
    const rx2 = Math.sin(z2 * 0.00085) * 190 - 40;
    const r1 = project(rx1 - 52, 3, z), r2 = project(rx1 + 52, 3, z);
    const r3 = project(rx2 + 52, 3, z2), r4 = project(rx2 - 52, 3, z2);
    if (r1 && r2 && r3 && r4) poly([r1, r2, r3, r4], idx % 2 ? '#4d9ec4' : '#5db0d2');
    if (idx % 3 === 0) {
      for (let i = 0; i < 7; i++) {
        const tx = (i % 2 ? 1 : -1) * (300 + ((idx * 37 + i * 151) % 620));
        const p = project(tx, 0, z + ((i * 53) % seg));
        if (p && p.dz < 2600) {
          const s = clamp(p.s * 16, 1, 26);
          ctx.fillStyle = '#4b3a28';
          ctx.fillRect(p.x - s * 0.08, p.y - s * 0.5, s * 0.16, s * 0.5);
          ctx.fillStyle = i % 2 ? '#2f6b3c' : '#3d7f45';
          ctx.beginPath(); ctx.arc(p.x, p.y - s * 0.75, s * 0.55, 0, 7); ctx.fill();
        }
      }
    }
    if (idx % 11 === 0) {
      for (let i = 0; i < 5; i++) {
        const p = project(340 + i * 72, 0, z + i * 24);
        if (p && p.dz < 3000) {
          const s = clamp(p.s * 22, 2, 34);
          ctx.fillStyle = '#f2e4c8';
          ctx.fillRect(p.x - s / 2, p.y - s * 0.55, s, s * 0.55);
          ctx.fillStyle = '#a34a3a';
          ctx.beginPath();
          ctx.moveTo(p.x - s * 0.62, p.y - s * 0.55);
          ctx.lineTo(p.x, p.y - s);
          ctx.lineTo(p.x + s * 0.62, p.y - s * 0.55);
          ctx.closePath(); ctx.fill();
          // Windows glow warmer as dusk falls — the village lights its
          // own lanterns to answer yours.
          ctx.fillStyle = dusk > 0.25 ? '#ffd76a' : '#ffe9a3';
          ctx.fillRect(p.x - s * 0.12, p.y - s * 0.38, s * 0.24, s * 0.24);
        }
      }
    }
  }
  drawRunway();
}

function drawRunway() {
  const z0 = RUNWAY_Z, z1 = COURSE + 260;
  const a = project(-95, 4, z0), b = project(95, 4, z0);
  const c = project(95, 4, z1), d = project(-95, 4, z1);
  if (!(a && b && c && d)) return;
  poly([a, b, c, d], '#3c424c');
  for (let z = z0; z <= z1; z += 90) {
    for (const x of [-95, 95]) {
      const p = project(x, 6, z);
      if (p) {
        ctx.fillStyle = '#ffe9a3';
        ctx.shadowColor = '#ffbf47';
        ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 3, 1.5, 7), 0, 7); ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    const p1 = project(0, 5, z), p2 = project(0, 5, z + 42);
    if (p1 && p2) {
      ctx.strokeStyle = '#f5f2e6';
      ctx.lineWidth = clamp(p1.s * 4, 1, 8);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
  }
  for (let i = -3; i <= 3; i++) {
    const p1 = project(i * 24, 5, z0 + 18), p2 = project(i * 24, 5, z0 + 95);
    if (p1 && p2) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = clamp(p1.s * 7, 1, 12);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
  }
  // PAPI bar: four lamps left of the threshold. White = above the glide
  // path, red = below it. Two and two means you are coming home true.
  const dist = Math.max(1, z0 - plane.z);
  const glide = plane.alt / dist; // ~0.09 is a gentle 5-degree approach here
  const whites = glide > 0.16 ? 4 : glide > 0.11 ? 3 : glide > 0.065 ? 2 : glide > 0.04 ? 1 : 0;
  for (let i = 0; i < 4; i++) {
    const p = project(-150 - i * 26, 8, z0 + 60);
    if (!p) continue;
    ctx.fillStyle = i < whites ? '#ffffff' : '#ff4a3d';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 5, 2, 10), 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Control tower with a lit cab.
  const tw = project(210, 0, z0 + 240);
  if (tw) {
    const s = clamp(tw.s * 30, 3, 70);
    ctx.fillStyle = '#e8e0cc';
    ctx.fillRect(tw.x - s * 0.35, tw.y - s * 1.5, s * 0.7, s * 1.5);
    ctx.fillStyle = '#31536e';
    ctx.fillRect(tw.x - s * 0.5, tw.y - s * 1.85, s, s * 0.4);
    ctx.fillStyle = '#bfe8ff';
    ctx.fillRect(tw.x - s * 0.42, tw.y - s * 1.78, s * 0.84, s * 0.24);
  }
  // Windsock streams with the actual wind value the physics uses.
  const ws = project(-190, 0, z0 + 180);
  if (ws) {
    const s = clamp(ws.s * 26, 3, 56);
    ctx.strokeStyle = '#e8e0cc';
    ctx.lineWidth = Math.max(1.5, s * 0.06);
    ctx.beginPath(); ctx.moveTo(ws.x, ws.y); ctx.lineTo(ws.x, ws.y - s * 1.4); ctx.stroke();
    const dir = wind + gust >= 0 ? 1 : -1;
    const len = s * (0.7 + Math.min(0.8, Math.abs(wind + gust) / 30));
    ctx.fillStyle = '#e8734a';
    ctx.beginPath();
    ctx.moveTo(ws.x, ws.y - s * 1.4);
    ctx.lineTo(ws.x + dir * len, ws.y - s * 1.28);
    ctx.lineTo(ws.x, ws.y - s * 1.14);
    ctx.closePath(); ctx.fill();
  }
}

function drawClouds() {
  const sorted = [...clouds].sort((p, q) => q.z - p.z);
  for (const cl of sorted) {
    let z = cl.z;
    while (z < plane.z - 200) z += COURSE;
    const p = project(cl.x, cl.alt, z);
    if (!p || p.dz > 7000) continue;
    const s = clamp(p.s * 95 * cl.s, 4, 150);
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    for (const [o, r] of [[-0.8, 0.55], [0, 0.85], [0.8, 0.6], [0.35, 0.7]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + o * s, p.y - Math.abs(o) * s * 0.12, s * r, s * r * 0.42, 0, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(190,215,240,.45)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + s * 0.18, s * 0.95, s * 0.26, 0, 0, 7);
    ctx.fill();
  }
}

function drawRings() {
  const next = nextRing();
  const sorted = [...rings].sort((p, q) => q.z - p.z);
  for (const r of sorted) {
    const p = project(r.x, r.alt, r.z);
    if (!p || p.dz > 6500) continue;
    const rad = r.r * p.s;
    if (rad < 2) continue;
    const pulse = next === r ? 1 + Math.sin(tGlobal * 4) * 0.035 : 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(pulse, pulse);
    // Golden core: the inner third that pays the PERFECT bonus.
    if (!r.hit && !r.missed && rad > 14) {
      ctx.fillStyle = 'rgba(255,214,90,.16)';
      ctx.beginPath(); ctx.arc(0, 0, rad / 3, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,224,120,.65)';
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, rad / 3, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.shadowColor = r.hit ? '#7dff9a' : '#ffbf47';
    ctx.shadowBlur = clamp(rad * 0.35, 0, 34);
    ctx.strokeStyle = r.hit ? 'rgba(110,255,150,.75)' : r.missed ? 'rgba(160,170,185,.5)' : '#ffb52e';
    ctx.lineWidth = clamp(rad * 0.11, 2, 18);
    ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.stroke();
    ctx.strokeStyle = r.hit ? '#d8ffe0' : '#ffe9a3';
    ctx.lineWidth = clamp(rad * 0.045, 1, 7);
    ctx.beginPath(); ctx.arc(0, 0, rad * 0.93, 0, 7); ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 8; i++) {
      const ang = i / 8 * Math.PI * 2 + tGlobal * 0.15;
      const lx = Math.cos(ang) * rad, ly = Math.sin(ang) * rad;
      const ls = clamp(rad * 0.09, 1.5, 11);
      ctx.fillStyle = r.hit ? '#baffd0' : '#ffdf8a';
      ctx.beginPath(); ctx.ellipse(lx, ly, ls * 0.72, ls, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#c7532e';
      ctx.fillRect(lx - ls * 0.5, ly - ls * 1.12, ls, ls * 0.24);
    }
    if (rad > 26) {
      ctx.fillStyle = '#fff7dd';
      ctx.font = 'bold ' + clamp(rad * 0.42, 12, 34) + 'px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText(r.hit ? '✓' : String(r.id), 0, rad * 0.15);
    }
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of particles) {
    const q = project(p.x, p.alt, p.z);
    if (!q) continue;
    if (p.streak) {
      ctx.strokeStyle = 'hsla(' + p.hue + ',90%,80%,' + clamp(p.life, 0, 1) * 0.7 + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x + (q.x - W / 2) * 0.06, q.y + (q.y - H / 2) * 0.06);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'hsla(' + p.hue + ',95%,68%,' + clamp(p.life, 0, 1) * 0.85 + ')';
      ctx.beginPath(); ctx.arc(q.x, q.y, clamp(q.s * 4, 1, 7), 0, 7); ctx.fill();
    }
  }
  for (const b of birds) {
    let z = b.z;
    while (z < plane.z - 100) z += 9000;
    const p = project(b.x + Math.sin(tGlobal + b.ph) * 30, b.alt, z);
    if (!p || p.dz > 3500) continue;
    const s = clamp(p.s * 13, 2, 17);
    const flap = Math.sin(tGlobal * 9 + b.ph) * s * 0.45;
    ctx.strokeStyle = 'rgba(35,45,65,.85)';
    ctx.lineWidth = clamp(s * 0.14, 1, 3);
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y - flap);
    ctx.quadraticCurveTo(p.x - s * 0.35, p.y + s * 0.25, p.x, p.y);
    ctx.quadraticCurveTo(p.x + s * 0.35, p.y + s * 0.25, p.x + s, p.y - flap);
    ctx.stroke();
  }
  for (const p of popups) {
    const q = project(p.x, p.alt + (1.6 - p.life) * 26, p.z);
    if (!q) continue;
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.font = 'bold 30px Georgia';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 8;
    ctx.fillText(p.text, q.x, q.y);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

function drawPlane() {
  const cx = W / 2 + Math.sin(tGlobal * 1.7) * 3;
  const cy = 548 - plane.pitch * 34 + Math.sin(tGlobal * 2.3) * 3;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.bank * 0.62);
  ctx.scale(1, 1 - Math.abs(plane.pitch) * 0.08);
  ctx.fillStyle = 'rgba(255,190,90,.20)';
  ctx.beginPath(); ctx.ellipse(0, 58, 190, 26, 0, 0, 7); ctx.fill();

  const wing = side => {
    ctx.beginPath();
    ctx.moveTo(side * 28, -6);
    ctx.lineTo(side * 252, 34);
    ctx.lineTo(side * 268, 58);
    ctx.lineTo(side * 40, 42);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -10, 0, 60);
    g.addColorStop(0, '#f3e3bd');
    g.addColorStop(1, '#c99b5f');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#7a5526';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#c7532e';
    ctx.beginPath();
    ctx.moveTo(side * 218, 27);
    ctx.lineTo(side * 252, 34);
    ctx.lineTo(side * 268, 58);
    ctx.lineTo(side * 226, 52);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(122,85,38,.55)';
    ctx.beginPath(); ctx.moveTo(side * 70, 16); ctx.lineTo(side * 235, 47); ctx.stroke();
    ctx.fillStyle = '#31536e';
    ctx.beginPath(); ctx.arc(side * 150, 30, 17, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffcf5c';
    ctx.beginPath(); ctx.arc(side * 150, 30, 9, 0, 7); ctx.fill();
  };
  wing(-1); wing(1);

  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 12, 86);
    ctx.lineTo(side * 104, 112);
    ctx.lineTo(side * 108, 128);
    ctx.lineTo(side * 14, 112);
    ctx.closePath();
    ctx.fillStyle = '#e4c88f';
    ctx.fill();
    ctx.strokeStyle = '#7a5526';
    ctx.stroke();
    ctx.fillStyle = '#c7532e';
    ctx.fillRect(side > 0 ? 82 : -104, 104, 22, 17);
  }

  const fg = ctx.createLinearGradient(-48, 0, 48, 0);
  fg.addColorStop(0, '#8c5a2b');
  fg.addColorStop(0.28, '#e8c98d');
  fg.addColorStop(0.5, '#fff0c8');
  fg.addColorStop(0.75, '#dfb877');
  fg.addColorStop(1, '#7c4f24');
  ctx.beginPath();
  ctx.moveTo(0, -128);
  ctx.bezierCurveTo(34, -112, 46, -58, 42, 8);
  ctx.bezierCurveTo(39, 62, 26, 104, 0, 122);
  ctx.bezierCurveTo(-26, 104, -39, 62, -42, 8);
  ctx.bezierCurveTo(-46, -58, -34, -112, 0, -128);
  ctx.closePath();
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = '#6e471d';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = '#c7532e';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(0, -118); ctx.lineTo(0, 112); ctx.stroke();

  const cg = ctx.createLinearGradient(-28, -92, 30, -18);
  cg.addColorStop(0, '#bfe8ff');
  cg.addColorStop(0.5, '#3d7296');
  cg.addColorStop(1, '#17374f');
  ctx.beginPath(); ctx.ellipse(0, -56, 27, 44, 0, 0, 7);
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = '#5b3c18'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = 'rgba(20,28,42,.9)';
  ctx.beginPath(); ctx.arc(0, -48, 13, 0, 7); ctx.fill();
  ctx.fillRect(-14, -38, 28, 24);
  ctx.fillStyle = '#e8b04b';
  ctx.beginPath(); ctx.arc(0, -52, 14, Math.PI, 0); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-17, -86);
  ctx.quadraticCurveTo(-22, -58, -13, -34);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, 58); ctx.lineTo(0, 118); ctx.lineTo(-4, 128); ctx.lineTo(-4, 72);
  ctx.closePath();
  ctx.fillStyle = '#c7532e';
  ctx.fill();

  ctx.fillStyle = '#6e471d';
  ctx.beginPath(); ctx.ellipse(0, -128, 17, 12, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.translate(0, -138);
  ctx.rotate(tGlobal * 38);
  ctx.fillStyle = 'rgba(60,42,24,.55)';
  for (const ang of [0, Math.PI / 2]) {
    ctx.save();
    ctx.rotate(ang);
    ctx.beginPath(); ctx.ellipse(0, -44, 8, 44, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 44, 8, 44, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,240,200,.35)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, -138, 88, 0, 7); ctx.stroke();

  for (const side of [-1, 1]) {
    const lx = side * 262, ly = 62;
    ctx.shadowColor = '#ffbf47';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ffdf8a';
    ctx.beginPath(); ctx.ellipse(lx, ly, 9, 12, 0, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#c7532e';
    ctx.fillRect(lx - 7, ly - 15, 14, 5);
  }
  ctx.restore();
}

function gauge(x, y, r, label, value, unit, min, max, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(16,24,38,.88)';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,200,.25)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, r - 6, 0, 7); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = '#e8ddc0';
    ctx.lineWidth = i % 5 ? 1.5 : 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r - 13), Math.sin(a) * (r - 13));
    ctx.lineTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
    ctx.stroke();
  }
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = Math.PI * 0.75 + t * Math.PI * 1.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(a) * (r - 16), Math.sin(a) * (r - 16));
  ctx.stroke();
  ctx.fillStyle = '#ffcf5c';
  ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill();
  ctx.fillStyle = '#f5ecd2';
  ctx.textAlign = 'center';
  ctx.font = 'bold 17px Georgia';
  ctx.fillText(Math.round(value) + unit, 0, r * 0.52);
  ctx.font = '10px Georgia';
  ctx.fillStyle = '#cbbd93';
  ctx.fillText(label, 0, -r * 0.42);
  ctx.restore();
}

function drawCourseRibbon() {
  // A slim route ribbon under the compass: twelve lantern dots, the plane
  // as a moving marker, and the runway flag at the far end.
  const x0 = W / 2 - 260, x1 = W / 2 + 260, y = 92;
  ctx.fillStyle = 'rgba(13,20,34,.55)';
  roundRect(x0 - 14, y - 13, (x1 - x0) + 28, 26, 13);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,.35)';
  ctx.lineWidth = 1;
  roundRect(x0 - 14, y - 13, (x1 - x0) + 28, 26, 13);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(245,236,210,.5)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  for (const r of rings) {
    const x = x0 + (r.z / COURSE) * (x1 - x0);
    ctx.fillStyle = r.hit ? (r.perfect ? '#ffe066' : '#7dff9a') : r.missed ? '#8a94a6' : '#ffb52e';
    ctx.beginPath(); ctx.arc(x, y, r.perfect ? 5 : 4, 0, 7); ctx.fill();
  }
  const px = x0 + clamp(plane.z / COURSE, 0, 1) * (x1 - x0);
  ctx.fillStyle = '#fff7dd';
  ctx.beginPath();
  ctx.moveTo(px + 8, y); ctx.lineTo(px - 6, y - 6); ctx.lineTo(px - 2, y); ctx.lineTo(px - 6, y + 6);
  ctx.closePath(); ctx.fill();
  ctx.font = '14px Georgia';
  ctx.textAlign = 'center';
  ctx.fillText('🛬', x1 + 2, y + 5);
}

function drawHUD() {
  ctx.fillStyle = 'rgba(13,20,34,.72)';
  roundRect(24, 20, 448, 58, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,.55)';
  ctx.lineWidth = 1.5;
  roundRect(24, 20, 448, 58, 14); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffdf8a';
  ctx.font = 'bold 25px Georgia';
  ctx.fillText('🏮 ' + score.toLocaleString(), 42, 57);
  ctx.fillStyle = '#f5ecd2';
  ctx.font = '19px Georgia';
  const lit = rings.filter(r => r.hit).length;
  ctx.fillText('Rings ' + lit + '/' + TOTAL_RINGS + (perfects ? '  ✦' + perfects : '')
    + (combo > 1 ? '  ·  combo ×' + combo : ''), 215, 57);

  ctx.fillStyle = 'rgba(13,20,34,.72)';
  roundRect(W - 274, 20, 250, 58, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,92,.55)';
  roundRect(W - 274, 20, 250, 58, 14); ctx.stroke();
  ctx.fillStyle = gust > 4 ? '#ffb59a' : '#f5ecd2';
  ctx.font = '19px Georgia';
  ctx.textAlign = 'right';
  const mm = String(Math.floor(timer / 60)).padStart(2, '0');
  const ss = String(Math.floor(timer % 60)).padStart(2, '0');
  const windTotal = wind + gust;
  ctx.fillText('⏱ ' + mm + ':' + ss + '   wind ' + (windTotal >= 0 ? '→' : '←')
    + Math.abs(windTotal).toFixed(0) + (gust > 4 ? ' gust!' : ''), W - 42, 57);

  // Compass tape with cardinal points.
  ctx.fillStyle = 'rgba(13,20,34,.66)';
  roundRect(W / 2 - 150, 20, 300, 44, 12); ctx.fill();
  ctx.save();
  ctx.beginPath(); roundRect(W / 2 - 150, 20, 300, 44, 12); ctx.clip();
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px Georgia';
  for (let d = -60; d <= 60; d += 15) {
    const hdg = ((Math.round(plane.heading / 15) * 15 + d) % 360 + 360) % 360;
    const x = W / 2 + d * 2.45;
    ctx.fillStyle = d === 0 ? '#ffcf5c' : '#d8e4ee';
    const lab = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[hdg]
      || String(hdg).padStart(3, '0');
    ctx.fillText(lab, x, 48);
    ctx.fillRect(x - 1, 52, 2, 7);
  }
  ctx.restore();
  ctx.fillStyle = '#ffcf5c';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 7, 64); ctx.lineTo(W / 2 + 7, 64); ctx.lineTo(W / 2, 74);
  ctx.closePath(); ctx.fill();

  drawCourseRibbon();

  const next = nextRing();
  if (next && state === 'play') {
    const dx = next.x - plane.x, dy = next.alt - plane.alt;
    const dist = Math.round(next.z - plane.z);
    ctx.save();
    ctx.translate(W / 2, 138);
    if (Math.abs(dx) > 30) ctx.rotate(clamp(Math.atan2(-dy, dx), -1.2, 1.2));
    ctx.fillStyle = '#ffcf5c';
    ctx.beginPath();
    ctx.moveTo(18, 0); ctx.lineTo(-10, -9); ctx.lineTo(-4, 0); ctx.lineTo(-10, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 16px Georgia';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
    ctx.fillText('Ring ' + next.id + ' · ' + dist + ' m', W / 2, 166);
    ctx.shadowBlur = 0;
  } else if (state === 'play' && plane.z < COURSE) {
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 16px Georgia';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
    ctx.fillText('🛬 Runway · ' + Math.max(0, Math.round(RUNWAY_Z - plane.z)) + ' m'
      + '   alt ' + Math.round(plane.alt) + ' m · ' + Math.round(plane.speed) + ' kt', W / 2, 166);
    ctx.shadowBlur = 0;
  }

  if (msgT > 0 && state === 'play') {
    ctx.font = 'italic 22px Georgia';
    const mw = ctx.measureText(msg).width + 44;
    ctx.fillStyle = 'rgba(13,20,34,.62)';
    roundRect(W / 2 - mw / 2, 178, mw, 40, 12); ctx.fill();
    ctx.fillStyle = '#ffe9a3';
    ctx.textAlign = 'center';
    ctx.fillText(msg, W / 2, 206);
  }

  // Instrument panel: altitude, airspeed, attitude, heading, throttle.
  const pg = ctx.createLinearGradient(0, H - 118, 0, H);
  pg.addColorStop(0, 'rgba(24,32,48,.92)');
  pg.addColorStop(1, 'rgba(10,15,26,.97)');
  ctx.fillStyle = pg;
  ctx.fillRect(0, H - 112, W, 112);
  ctx.strokeStyle = '#c9a35c';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, H - 112); ctx.lineTo(W, H - 112); ctx.stroke();
  gauge(92, H - 56, 48, 'ALTITUDE', plane.alt, ' m', 0, 720, '#7dd3fc');
  gauge(222, H - 56, 48, 'AIRSPEED', plane.speed, ' kt', 0, 300,
    plane.speed < STALL_SPEED ? '#ff7a6b' : '#ffcf5c');
  ctx.save();
  ctx.translate(352, H - 56);
  ctx.beginPath(); ctx.arc(0, 0, 48, 0, 7); ctx.clip();
  ctx.rotate(-plane.bank * 0.62);
  ctx.translate(0, plane.pitch * 26);
  ctx.fillStyle = '#5db0d2'; ctx.fillRect(-60, -70, 120, 70);
  ctx.fillStyle = '#8a6a3d'; ctx.fillRect(-60, 0, 120, 70);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-60, 0); ctx.lineTo(60, 0); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(352, H - 56, 48, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffcf5c'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(322, H - 56); ctx.lineTo(342, H - 56);
  ctx.moveTo(362, H - 56); ctx.lineTo(382, H - 56);
  ctx.stroke();
  ctx.fillStyle = '#cbbd93';
  ctx.font = '10px Georgia';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', 352, H - 22);
  gauge(W - 352, H - 56, 48, 'HEADING', plane.heading, '°', 0, 360, '#a7f3c0');
  gauge(W - 222, H - 56, 48, 'THROTTLE', plane.throttle * 100, '%', 0, 100, '#ffb52e');
  ctx.fillStyle = '#f5ecd2';
  ctx.font = '16px Georgia';
  ctx.textAlign = 'left';
  ctx.fillText('V/S ' + (plane.pitch * 900 >= 0 ? '+' : '') + Math.round(plane.pitch * 900) + ' ft/min', W - 150, H - 72);
  ctx.fillText('DIST ' + Math.max(0, Math.round((COURSE - plane.z) / 100) / 10) + ' km', W - 150, H - 44);
  if (plane.speed < STALL_SPEED && state === 'play' && Math.sin(tGlobal * 8) > 0) {
    ctx.fillStyle = '#ff5a47';
    ctx.font = 'bold 24px Georgia';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ STALL — nose down / add throttle', W / 2, H - 128);
  }
  ctx.fillStyle = 'rgba(245,236,210,.75)';
  ctx.font = '14px Georgia';
  ctx.textAlign = 'center';
  ctx.fillText('←→ bank · ↑↓ climb/dive · Shift throttle · Space boost · P pause', W / 2, H - 16);
}

function drawTitle() {
  ctx.fillStyle = 'rgba(10,16,30,.42)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffdf8a';
  ctx.font = 'bold 84px Georgia';
  ctx.fillText('Lantern Skies', W / 2, 178);
  ctx.fillStyle = '#fff3d6';
  ctx.font = 'italic 30px Georgia';
  ctx.fillText('— Dawn Courier —', W / 2, 222);
  ctx.shadowBlur = 8;
  ctx.font = '21px Georgia';
  ctx.fillStyle = '#eef3f8';
  ctx.fillText('Thread 12 golden rings over the river valley —', W / 2, 286);
  ctx.fillText('hit the glowing core for PERFECT, then land by dusk.', W / 2, 316);
  ctx.shadowBlur = 0;
  const pulse = 1 + Math.sin(tGlobal * 3) * 0.02;
  ctx.save();
  ctx.translate(W / 2, 392);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = 'rgba(199,83,46,.95)';
  roundRect(-170, -32, 340, 64, 32); ctx.fill();
  ctx.strokeStyle = '#ffdf8a'; ctx.lineWidth = 2;
  roundRect(-170, -32, 340, 64, 32); ctx.stroke();
  ctx.fillStyle = '#fff7dd';
  ctx.font = 'bold 26px Georgia';
  ctx.fillText('▶  Take off  (Enter)', 0, 9);
  ctx.restore();
  ctx.fillStyle = 'rgba(245,236,210,.92)';
  ctx.font = '17px Georgia';
  ctx.fillText('← → bank · ↑ ↓ climb / dive · or drag to steer · Shift/Ctrl throttle · Space boost', W / 2, 478);
  ctx.fillText('Below 96 kt you stall. On final: two white, two red on the PAPI bar, slow and centred.', W / 2, 506);
  if (best > 0) {
    ctx.fillStyle = '#ffdf8a';
    ctx.font = 'bold 19px Georgia';
    ctx.fillText('🏮 Best delivery: ' + best.toLocaleString(), W / 2, 544);
  }
}

function drawEnd() {
  ctx.fillStyle = 'rgba(10,16,30,.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 16;
  const lit = rings.filter(r => r.hit).length;
  if (state === 'won') {
    ctx.fillStyle = '#ffdf8a';
    ctx.font = 'bold 64px Georgia';
    ctx.fillText('🏮 Home by lantern-light', W / 2, 196);
    // The grade seal.
    ctx.save();
    ctx.translate(W / 2 + 330, 252);
    ctx.rotate(0.14);
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 52, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,224,102,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 43, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 58px Georgia';
    ctx.fillText(landingGrade || 'A', 0, 20);
    ctx.font = '11px Georgia';
    ctx.fillText('LANDING', 0, 38);
    ctx.restore();
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'italic 26px Georgia';
    ctx.fillText(landingNote, W / 2, 252);
    ctx.font = '21px Georgia';
    ctx.fillText('Rings lit ' + lit + '/' + TOTAL_RINGS + '  ·  ✦ perfect cores ' + perfects
      + '  ·  best combo ×' + bestCombo, W / 2, 292);
  } else {
    ctx.fillStyle = '#ff9a86';
    ctx.font = 'bold 64px Georgia';
    ctx.fillText('A rough landing…', W / 2, 210);
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'italic 25px Georgia';
    ctx.fillText('The valley keeps its lanterns. Climb, slow down,', W / 2, 262);
    ctx.fillText('watch the PAPI bar, and try the approach again.', W / 2, 294);
    ctx.font = '21px Georgia';
    ctx.fillText('Rings lit ' + lit + '/' + TOTAL_RINGS + '  ·  ✦ perfect cores ' + perfects, W / 2, 332);
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffdf8a';
  ctx.font = 'bold 40px Georgia';
  ctx.fillText('Score  ' + score.toLocaleString()
    + (best > score ? '    ·    Best  ' + best.toLocaleString() : ''), W / 2, 376);
  ctx.fillStyle = 'rgba(199,83,46,.95)';
  roundRect(W / 2 - 170, 410, 340, 64, 32); ctx.fill();
  ctx.strokeStyle = '#ffdf8a'; ctx.lineWidth = 2;
  roundRect(W / 2 - 170, 410, 340, 64, 32); ctx.stroke();
  ctx.fillStyle = '#fff7dd';
  ctx.font = 'bold 25px Georgia';
  ctx.fillText('↻  Fly again  (R)', W / 2, 451);
}

function drawPaused() {
  ctx.fillStyle = 'rgba(10,16,30,.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffdf8a';
  ctx.font = 'bold 56px Georgia';
  ctx.fillText('⏸  Holding pattern', W / 2, 320);
  ctx.fillStyle = '#fff3d6';
  ctx.font = '22px Georgia';
  ctx.fillText('Press P to resume · R to restart the delivery', W / 2, 368);
}

function draw() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 16, (Math.random() - 0.5) * shake * 12);
  drawSky();
  drawMountains();
  drawTerrain();
  drawClouds();
  drawRings();
  drawParticles();
  drawPlane();
  ctx.restore();
  drawHUD();
  if (state === 'title') drawTitle();
  if (state === 'won' || state === 'lost') drawEnd();
  if (state === 'paused') drawPaused();
}

function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
