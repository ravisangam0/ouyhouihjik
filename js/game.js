(() => {
  'use strict';

  const STORAGE_KEY = 'fruitForgeSliceStats_v1';
  const SETTINGS_KEY = 'fruitForgeSliceSettings_v1';
  const GAME_DURATION = 90;
  const STARTING_LIVES = 3;
  const GRAVITY = 980;
  const MAX_DT = 1 / 30;
  const COMBO_WINDOW_MS = 760;
  const TRAIL_LIFETIME_MS = 230;
  const TWO_PI = Math.PI * 2;
  let RENDER_FAST = false;

  const FRUIT_TYPES = [
    { id: 'apple', label: 'Apple', radius: 32, weight: 1.02, speed: 1.00, rotation: 2.9, score: 10, skin: '#e83d45', flesh: '#fff1c7', juice: '#ff4a5b' },
    { id: 'banana', label: 'Banana', radius: 38, weight: 0.82, speed: 1.08, rotation: 2.2, score: 12, skin: '#ffd84d', flesh: '#fff3a2', juice: '#ffe26a' },
    { id: 'orange', label: 'Orange', radius: 31, weight: 0.98, speed: 1.04, rotation: 3.1, score: 10, skin: '#ff9d21', flesh: '#ffd26a', juice: '#ffad32' },
    { id: 'watermelon', label: 'Watermelon', radius: 45, weight: 1.22, speed: 0.88, rotation: 1.9, score: 16, skin: '#29b857', flesh: '#ff4d64', juice: '#ff5168' },
    { id: 'pineapple', label: 'Pineapple', radius: 40, weight: 1.16, speed: 0.92, rotation: 2.0, score: 18, skin: '#d9952d', flesh: '#ffd65a', juice: '#ffd55e' },
    { id: 'kiwi', label: 'Kiwi', radius: 29, weight: 0.93, speed: 1.15, rotation: 3.5, score: 14, skin: '#7b4a23', flesh: '#85e646', juice: '#92ee50' },
    { id: 'mango', label: 'Mango', radius: 37, weight: 1.04, speed: 1.02, rotation: 2.4, score: 15, skin: '#ffb02e', flesh: '#ffd15c', juice: '#ffc247' },
    { id: 'coconut', label: 'Coconut', radius: 34, weight: 1.35, speed: 0.83, rotation: 1.7, score: 20, skin: '#8a572f', flesh: '#f7f0df', juice: '#f8ead4' },
    { id: 'strawberry', label: 'Strawberry', radius: 28, weight: 0.76, speed: 1.24, rotation: 3.7, score: 14, skin: '#f2384d', flesh: '#ff8a91', juice: '#ff4058' },
    { id: 'dragonfruit', label: 'Dragon Fruit', radius: 39, weight: 1.0, speed: 1.0, rotation: 2.8, score: 22, skin: '#f34fc7', flesh: '#fff5fb', juice: '#ff69da' }
  ];

  const FRUIT_BY_ID = new Map(FRUIT_TYPES.map((fruit) => [fruit.id, fruit]));

  const BOMB_DEF = {
    radius: 34,
    weight: 1.08,
    speed: 0.96,
    rotation: 2.6
  };

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const rand = (min, max) => min + Math.random() * (max - min);
  const randInt = (min, max) => Math.floor(rand(min, max + 1));
  const chance = (probability) => Math.random() < probability;
  const choose = (array) => array[Math.floor(Math.random() * array.length)];
  const formatNumber = (value) => Number(value || 0).toLocaleString('en-IN');
  const formatPercent = (value) => `${Math.round(Number(value || 0))}%`;

  function defaultStats() {
    return {
      highestScore: 0,
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      winningRatio: 0,
      accuracy: 0,
      longestCombo: 0,
      bestCombo: 0,
      fruitCut: 0,
      bombHit: 0,
      lastPlayed: 'Never',
      totalSliceAttempts: 0,
      totalSuccessfulSliceAttempts: 0
    };
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return { ...fallback, ...JSON.parse(raw) };
    } catch (_error) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_error) {
      // LocalStorage may be unavailable in strict private browsing. The in-memory copy keeps the game playable.
    }
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const apx = px - ax;
    const apy = py - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq <= 0.001) return Math.hypot(px - ax, py - ay);
    const t = clamp((apx * abx + apy * aby) / lenSq, 0, 1);
    const cx = ax + abx * t;
    const cy = ay + aby * t;
    return Math.hypot(px - cx, py - cy);
  }

  function roundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  class AudioManager {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.enabled = true;
      this.supported = Boolean(window.AudioContext || window.webkitAudioContext);
      const settings = loadJSON(SETTINGS_KEY, { muted: false });
      this.muted = Boolean(settings.muted);
    }

    init() {
      if (!this.supported || this.ctx) return;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioContextClass();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(this.ctx.destination);
    }

    resume() {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.muted = muted;
      saveJSON(SETTINGS_KEY, { muted: this.muted });
      if (this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.018);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      if (!this.muted) this.playTap();
    }

    tone(frequency, duration, type = 'sine', volume = 0.15, startOffset = 0) {
      if (this.muted) return;
      this.resume();
      if (!this.ctx || !this.master) return;
      const now = this.ctx.currentTime + startOffset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + duration + 0.025);
    }

    noise(duration, volume = 0.22, lowpass = 1600) {
      if (this.muted) return;
      this.resume();
      if (!this.ctx || !this.master) return;
      const sampleRate = this.ctx.sampleRate;
      const buffer = this.ctx.createBuffer(1, Math.max(1, Math.floor(sampleRate * duration)), sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) {
        const decay = 1 - i / data.length;
        data[i] = (Math.random() * 2 - 1) * decay;
      }
      const source = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      filter.type = 'lowpass';
      filter.frequency.value = lowpass;
      gain.gain.value = volume;
      source.buffer = buffer;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      source.start();
    }

    playTap() {
      this.tone(520, 0.065, 'triangle', 0.08);
    }

    playSlice() {
      this.noise(0.105, 0.14, 5200);
      this.tone(rand(620, 840), 0.075, 'triangle', 0.05);
    }

    playCombo(combo) {
      const base = 560 + Math.min(combo, 10) * 32;
      this.tone(base, 0.08, 'square', 0.07);
      this.tone(base * 1.5, 0.105, 'triangle', 0.052, 0.045);
    }

    playCountdown(value) {
      this.tone(value === 0 ? 880 : 480 + (4 - value) * 70, value === 0 ? 0.22 : 0.14, 'sine', value === 0 ? 0.18 : 0.12);
    }

    playExplosion() {
      this.noise(0.55, 0.46, 900);
      this.tone(92, 0.45, 'sawtooth', 0.18);
      this.tone(46, 0.62, 'square', 0.12);
    }

    playGameOver() {
      this.tone(260, 0.18, 'sawtooth', 0.1);
      this.tone(190, 0.24, 'sawtooth', 0.09, 0.16);
      this.tone(118, 0.34, 'sawtooth', 0.08, 0.36);
    }

    playVictory() {
      [523, 659, 784, 1046].forEach((note, index) => {
        this.tone(note, 0.22, 'triangle', 0.1, index * 0.1);
      });
      this.noise(0.25, 0.08, 7800);
    }
  }

  class FlyingObject {
    constructor(x, y, vx, vy, radius, weight, rotationSpeed) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.radius = radius;
      this.weight = weight;
      this.rotation = rand(0, TWO_PI);
      this.rotationSpeed = rotationSpeed;
      this.dead = false;
      this.sliced = false;
      this.missed = false;
    }

    update(dt) {
      this.vy += GRAVITY * this.weight * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.rotation += this.rotationSpeed * dt;
    }
  }

  class Fruit extends FlyingObject {
    constructor(def, x, y, vx, vy, scale) {
      const radius = def.radius * scale;
      const rotationSpeed = rand(-def.rotation, def.rotation) || def.rotation;
      super(x, y, vx, vy, radius, def.weight, rotationSpeed);
      this.kind = 'fruit';
      this.def = def;
      this.scale = scale;
    }

    draw(ctx) {
      drawFruit(ctx, this.def, this.x, this.y, this.radius, this.rotation, 1);
    }
  }

  class Bomb extends FlyingObject {
    constructor(x, y, vx, vy, scale) {
      const radius = BOMB_DEF.radius * scale;
      const rotationSpeed = rand(-BOMB_DEF.rotation, BOMB_DEF.rotation) || BOMB_DEF.rotation;
      super(x, y, vx, vy, radius, BOMB_DEF.weight, rotationSpeed);
      this.kind = 'bomb';
      this.scale = scale;
      this.fusePhase = Math.random() * TWO_PI;
    }

    draw(ctx, time) {
      drawBomb(ctx, this.x, this.y, this.radius, this.rotation, time + this.fusePhase);
    }
  }

  class FruitPiece extends FlyingObject {
    constructor(def, x, y, vx, vy, radius, rotation, rotationSpeed, side, cutAngle) {
      super(x, y, vx, vy, radius, def.weight * 0.72, rotationSpeed);
      this.kind = 'piece';
      this.def = def;
      this.rotation = rotation;
      this.side = side;
      this.cutAngle = cutAngle;
      this.life = 2.8;
      this.alpha = 1;
    }

    update(dt) {
      super.update(dt);
      this.life -= dt;
      this.alpha = clamp(this.life / 0.75, 0, 1);
      if (this.life <= 0) this.dead = true;
    }

    draw(ctx) {
      drawFruitPiece(ctx, this.def, this.x, this.y, this.radius, this.rotation, this.side, this.cutAngle, this.alpha);
    }
  }

  class Particle {
    constructor(x, y, vx, vy, radius, color, life, type = 'circle') {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.radius = radius;
      this.color = color;
      this.life = life;
      this.maxLife = life;
      this.type = type;
      this.rotation = rand(0, TWO_PI);
      this.rotationSpeed = rand(-5, 5);
      this.dead = false;
    }

    update(dt) {
      this.vy += GRAVITY * 0.38 * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.rotation += this.rotationSpeed * dt;
      this.life -= dt;
      if (this.life <= 0) this.dead = true;
    }

    draw(ctx) {
      const alpha = clamp(this.life / this.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(this.x, this.y);
      ctx.rotate(this.rotation);
      ctx.fillStyle = this.color;
      if (this.type === 'spark') {
        roundedRect(ctx, -this.radius * 1.8, -this.radius * 0.35, this.radius * 3.6, this.radius * 0.7, this.radius * 0.35);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  class FloatingText {
    constructor(x, y, text, color, size = 24) {
      this.x = x;
      this.y = y;
      this.text = text;
      this.color = color;
      this.size = size;
      this.life = 0.92;
      this.maxLife = 0.92;
      this.vy = -58;
      this.dead = false;
    }

    update(dt) {
      this.y += this.vy * dt;
      this.life -= dt;
      if (this.life <= 0) this.dead = true;
    }

    draw(ctx) {
      const alpha = clamp(this.life / this.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${this.size}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(4, this.size * 0.18);
      ctx.strokeStyle = 'rgba(0,0,0,0.48)';
      ctx.fillStyle = this.color;
      ctx.strokeText(this.text, this.x, this.y);
      ctx.fillText(this.text, this.x, this.y);
      ctx.restore();
    }
  }

  function makeFruitGradient(ctx, radius, topColor, bottomColor) {
    const gradient = ctx.createRadialGradient(-radius * 0.35, -radius * 0.45, radius * 0.15, 0, 0, radius * 1.1);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(0.08, topColor);
    gradient.addColorStop(1, bottomColor);
    return gradient;
  }

  function drawLeaf(ctx, x, y, size, rotation, color = '#4fe26d') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(size * 0.4, -size * 0.95, size * 1.35, -size * 0.68, size * 1.55, 0);
    ctx.bezierCurveTo(size * 1.05, size * 0.35, size * 0.34, size * 0.35, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  function drawFruit(ctx, def, x, y, radius, rotation, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rotation);
    if (RENDER_FAST) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.38)';
      ctx.shadowBlur = radius * 0.24;
      ctx.shadowOffsetY = radius * 0.1;
    }

    switch (def.id) {
      case 'apple':
        drawApple(ctx, radius, def);
        break;
      case 'banana':
        drawBanana(ctx, radius, def);
        break;
      case 'orange':
        drawOrange(ctx, radius, def);
        break;
      case 'watermelon':
        drawWatermelon(ctx, radius, def);
        break;
      case 'pineapple':
        drawPineapple(ctx, radius, def);
        break;
      case 'kiwi':
        drawKiwi(ctx, radius, def);
        break;
      case 'mango':
        drawMango(ctx, radius, def);
        break;
      case 'coconut':
        drawCoconut(ctx, radius, def);
        break;
      case 'strawberry':
        drawStrawberry(ctx, radius, def);
        break;
      case 'dragonfruit':
        drawDragonFruit(ctx, radius, def);
        break;
      default:
        drawOrange(ctx, radius, def);
        break;
    }
    ctx.restore();
  }

  function drawApple(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#ff7b79', '#b71023');
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.92);
    ctx.bezierCurveTo(-r * 0.82, -r * 1.08, -r * 1.1, -r * 0.16, -r * 0.86, r * 0.42);
    ctx.bezierCurveTo(-r * 0.55, r * 1.12, r * 0.55, r * 1.12, r * 0.86, r * 0.42);
    ctx.bezierCurveTo(r * 1.1, -r * 0.16, r * 0.82, -r * 1.08, 0, -r * 0.92);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(120,0,15,0.32)';
    ctx.lineWidth = r * 0.06;
    ctx.stroke();
    ctx.strokeStyle = '#764019';
    ctx.lineWidth = r * 0.11;
    ctx.beginPath();
    ctx.moveTo(-r * 0.04, -r * 0.88);
    ctx.quadraticCurveTo(r * 0.05, -r * 1.2, r * 0.22, -r * 1.34);
    ctx.stroke();
    drawLeaf(ctx, r * 0.12, -r * 1.18, r * 0.42, -0.45);
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.36, r * 0.14, r * 0.29, -0.35, 0, TWO_PI);
    ctx.fill();
  }

  function drawBanana(ctx, r, def) {
    ctx.shadowBlur = r * 0.24;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#fff58b');
    g.addColorStop(0.5, def.skin);
    g.addColorStop(1, '#d79d21');
    ctx.strokeStyle = g;
    ctx.lineWidth = r * 0.48;
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, -r * 0.35);
    ctx.bezierCurveTo(-r * 0.36, r * 0.82, r * 0.72, r * 0.76, r * 1.08, -r * 0.14);
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(128,85,0,0.42)';
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.moveTo(-r * 0.82, -r * 0.28);
    ctx.bezierCurveTo(-r * 0.32, r * 0.54, r * 0.52, r * 0.52, r * 0.94, -r * 0.08);
    ctx.stroke();
    ctx.fillStyle = '#5d3b13';
    ctx.beginPath();
    ctx.arc(-r * 0.94, -r * 0.34, r * 0.12, 0, TWO_PI);
    ctx.arc(r * 1.08, -r * 0.14, r * 0.11, 0, TWO_PI);
    ctx.fill();
  }

  function drawOrange(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#ffc66f', '#e36c06');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,220,115,0.42)';
    ctx.lineWidth = r * 0.04;
    for (let i = 0; i < 7; i += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, r * (0.18 + i * 0.11), 0, TWO_PI);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.33)';
    ctx.beginPath();
    ctx.arc(-r * 0.32, -r * 0.35, r * 0.17, 0, TWO_PI);
    ctx.fill();
  }

  function drawWatermelon(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#64f176', '#087a31');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#c8ffb0';
    ctx.lineWidth = r * 0.07;
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.ellipse(i * r * 0.19, 0, r * (0.18 + Math.abs(i) * 0.03), r * 0.96, 0, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,70,20,0.26)';
    ctx.lineWidth = r * 0.04;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, TWO_PI);
    ctx.stroke();
  }

  function drawPineapple(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#ffe06b', '#b96f18');
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r * 0.75, r * 1.02, 0, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(102,63,7,0.36)';
    ctx.lineWidth = r * 0.045;
    for (let i = -5; i <= 5; i += 1) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, i * r * 0.23);
      ctx.lineTo(r * 0.72, i * r * 0.23 + r * 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.72, i * r * 0.23);
      ctx.lineTo(-r * 0.72, i * r * 0.23 + r * 0.85);
      ctx.stroke();
    }
    for (let i = -2; i <= 2; i += 1) drawLeaf(ctx, i * r * 0.13, -r * 0.84, r * 0.5, -Math.PI / 2 + i * 0.35, '#48d761');
  }

  function drawKiwi(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#9a612e', '#553214');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#88e94b';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#f8ffe6';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#1d2414';
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * TWO_PI;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48, r * 0.028, r * 0.055, a, 0, TWO_PI);
      ctx.fill();
    }
  }

  function drawMango(ctx, r, def) {
    const g = ctx.createRadialGradient(-r * 0.42, -r * 0.45, r * 0.12, 0, 0, r * 1.1);
    g.addColorStop(0, '#fff399');
    g.addColorStop(0.48, '#ffb12f');
    g.addColorStop(1, '#f04731');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-r * 0.28, -r * 0.95);
    ctx.bezierCurveTo(r * 0.65, -r * 0.98, r * 1.03, -r * 0.18, r * 0.78, r * 0.46);
    ctx.bezierCurveTo(r * 0.44, r * 1.15, -r * 0.58, r * 0.95, -r * 0.86, r * 0.26);
    ctx.bezierCurveTo(-r * 1.05, -r * 0.24, -r * 0.82, -r * 0.76, -r * 0.28, -r * 0.95);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.36, -r * 0.38, r * 0.13, r * 0.28, -0.42, 0, TWO_PI);
    ctx.fill();
  }

  function drawCoconut(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#a76a39', '#452915');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,230,190,0.13)';
    ctx.lineWidth = r * 0.04;
    for (let i = 0; i < 10; i += 1) {
      const a = i * 0.74;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      ctx.lineTo(Math.cos(a + 0.5) * r * 0.88, Math.sin(a + 0.5) * r * 0.88);
      ctx.stroke();
    }
    ctx.fillStyle = '#21150c';
    [[-0.18, -0.18], [0.18, -0.18], [0, 0.12]].forEach(([ex, ey]) => {
      ctx.beginPath();
      ctx.arc(ex * r, ey * r, r * 0.09, 0, TWO_PI);
      ctx.fill();
    });
  }

  function drawStrawberry(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#ff7885', '#c8102c');
    ctx.beginPath();
    ctx.moveTo(0, r * 1.05);
    ctx.bezierCurveTo(-r * 1.05, r * 0.22, -r * 0.85, -r * 0.72, -r * 0.26, -r * 0.82);
    ctx.bezierCurveTo(-r * 0.08, -r * 1.02, r * 0.08, -r * 1.02, r * 0.26, -r * 0.82);
    ctx.bezierCurveTo(r * 0.85, -r * 0.72, r * 1.05, r * 0.22, 0, r * 1.05);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffe790';
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 4 - (row % 2); col += 1) {
        const x = (col - 1.5 + (row % 2) * 0.35) * r * 0.28;
        const y = -r * 0.38 + row * r * 0.33;
        if (Math.abs(x) + Math.abs(y) * 0.35 < r * 0.76) {
          ctx.beginPath();
          ctx.ellipse(x, y, r * 0.035, r * 0.07, 0.25, 0, TWO_PI);
          ctx.fill();
        }
      }
    }
    for (let i = -2; i <= 2; i += 1) drawLeaf(ctx, i * r * 0.09, -r * 0.78, r * 0.36, -Math.PI / 2 + i * 0.42, '#50df66');
  }

  function drawDragonFruit(ctx, r, def) {
    ctx.fillStyle = makeFruitGradient(ctx, r, '#ff8be1', '#bb1896');
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.86, r * 1.02, 0, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * TWO_PI;
      drawLeaf(ctx, Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.72, r * 0.3, a - 0.25, '#77ee77');
    }
    ctx.fillStyle = '#fff5fb';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.52, r * 0.66, 0, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#161616';
    for (let i = 0; i < 20; i += 1) {
      const a = i * 2.399;
      const d = r * (0.12 + ((i * 37) % 100) / 100 * 0.45);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d * 1.08, r * 0.024, 0, TWO_PI);
      ctx.fill();
    }
  }

  function drawFruitPiece(ctx, def, x, y, radius, rotation, side, cutAngle, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rotation + side * 0.18);
    if (RENDER_FAST) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.34)';
      ctx.shadowBlur = radius * 0.16;
      ctx.shadowOffsetY = radius * 0.07;
    }

    ctx.save();
    ctx.beginPath();
    if (side < 0) {
      ctx.rect(-radius * 1.18, -radius * 1.28, radius * 1.18, radius * 2.56);
    } else {
      ctx.rect(0, -radius * 1.28, radius * 1.18, radius * 2.56);
    }
    ctx.clip();
    drawFruit(ctx, def, 0, 0, radius, cutAngle * 0.08, 1);
    ctx.restore();

    ctx.shadowColor = 'transparent';
    ctx.rotate(cutAngle * 0.08);
    const fleshGradient = ctx.createLinearGradient(0, -radius, 0, radius);
    fleshGradient.addColorStop(0, '#fff8e5');
    fleshGradient.addColorStop(0.35, def.flesh);
    fleshGradient.addColorStop(1, def.juice);
    ctx.fillStyle = fleshGradient;
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = radius * 0.045;
    ctx.beginPath();
    ctx.ellipse(side * radius * 0.12, 0, radius * 0.24, radius * 0.82, 0, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    if (['watermelon', 'kiwi', 'dragonfruit'].includes(def.id)) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      for (let i = 0; i < 6; i += 1) {
        const yy = -radius * 0.45 + i * radius * 0.18;
        ctx.beginPath();
        ctx.arc(side * radius * (0.05 + (i % 2) * 0.09), yy, radius * 0.026, 0, TWO_PI);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawBomb(ctx, x, y, r, rotation, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    if (RENDER_FAST) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = r * 0.24;
      ctx.shadowOffsetY = r * 0.12;
    }

    const body = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
    body.addColorStop(0, '#6d7488');
    body.addColorStop(0.28, '#252b3b');
    body.addColorStop(1, '#05070c');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = r * 0.055;
    ctx.stroke();

    ctx.fillStyle = '#151a24';
    roundedRect(ctx, -r * 0.22, -r * 1.16, r * 0.44, r * 0.28, r * 0.08);
    ctx.fill();
    ctx.strokeStyle = '#6b5332';
    ctx.lineWidth = r * 0.095;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.1);
    ctx.quadraticCurveTo(r * 0.34, -r * 1.52, r * 0.72, -r * 1.25);
    ctx.stroke();

    const flicker = 0.82 + Math.sin(time * 18) * 0.18;
    ctx.save();
    ctx.translate(r * 0.78, -r * 1.26);
    ctx.scale(flicker, flicker);
    ctx.fillStyle = '#ff3f2f';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.24);
    ctx.bezierCurveTo(r * 0.28, r * 0.04, r * 0.14, r * 0.31, 0, r * 0.38);
    ctx.bezierCurveTo(-r * 0.28, r * 0.12, -r * 0.18, -r * 0.12, 0, -r * 0.24);
    ctx.fill();
    ctx.fillStyle = '#fff36c';
    ctx.beginPath();
    ctx.arc(0, r * 0.08, r * 0.13, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.arc(-r * 0.33, -r * 0.35, r * 0.2, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  class Game {
    constructor() {
      this.root = document.getElementById('gameRoot');
      this.canvas = document.getElementById('gameCanvas');
      this.ctx = this.canvas.getContext('2d', { alpha: true, desynchronized: true });
      this.hud = document.getElementById('hud');
      this.countdownOverlay = document.getElementById('countdownOverlay');
      this.countdownNumber = document.getElementById('countdownNumber');

      this.screens = {
        menu: document.getElementById('menuScreen'),
        pause: document.getElementById('pauseScreen'),
        gameover: document.getElementById('gameOverScreen'),
        victory: document.getElementById('victoryScreen'),
        stats: document.getElementById('statsScreen')
      };

      this.dom = {
        score: document.getElementById('scoreValue'),
        timer: document.getElementById('timerValue'),
        combo: document.getElementById('comboValue'),
        lives: document.getElementById('livesValue'),
        menuBestScore: document.getElementById('menuBestScore'),
        menuWins: document.getElementById('menuWins'),
        menuAccuracy: document.getElementById('menuAccuracy'),
        gameOverReason: document.getElementById('gameOverReason'),
        gameOverScore: document.getElementById('gameOverScore'),
        gameOverCombo: document.getElementById('gameOverCombo'),
        gameOverFruit: document.getElementById('gameOverFruit'),
        victoryScore: document.getElementById('victoryScore'),
        victoryCombo: document.getElementById('victoryCombo'),
        victoryAccuracy: document.getElementById('victoryAccuracy'),
        statsGrid: document.getElementById('statsGrid'),
        hudMuteButton: document.getElementById('hudMuteButton'),
        menuMuteButton: document.getElementById('menuMuteButton')
      };

      this.audio = new AudioManager();
      this.stats = loadJSON(STORAGE_KEY, defaultStats());

      this.width = 1;
      this.height = 1;
      this.dpr = 1;
      this.state = 'menu';
      this.previousState = 'menu';
      this.lastFrame = 0;
      this.backgroundTime = 0;
      this.spawnAccumulator = 0;
      this.nextSpawnMs = 720;
      this.elapsed = 0;
      this.remaining = GAME_DURATION;
      this.score = 0;
      this.lives = STARTING_LIVES;
      this.currentCombo = 0;
      this.longestCombo = 0;
      this.bestSwipeCombo = 0;
      this.lastCutAt = 0;
      this.sessionFruitCut = 0;
      this.sessionBombHit = 0;
      this.sessionSliceAttempts = 0;
      this.sessionSuccessfulSliceAttempts = 0;
      this.sessionHits = 0;
      this.gameRecorded = false;
      this.countdownLeft = 0;
      this.lastCountdownShown = 0;
      this.screenShake = 0;
      this.screenShakePower = 0;
      this.fastMode = false;
      this.objects = [];
      this.pieces = [];
      this.particles = [];
      this.texts = [];
      this.pointerTrails = new Map();
      this.lastHud = {};

      this.bindEvents();
      this.resize();
      this.updateMuteUI();
      this.refreshStatsUI();
      this.showMenu();
      requestAnimationFrame((time) => this.loop(time));
    }

    bindEvents() {
      const click = (id, handler) => {
        const element = document.getElementById(id);
        element.addEventListener('click', (event) => {
          event.preventDefault();
          this.audio.resume();
          this.audio.playTap();
          handler();
        });
      };

      click('startButton', () => this.startGame());
      click('statsButton', () => this.showStats());
      click('menuMuteButton', () => this.toggleMute());
      click('hudMuteButton', () => this.toggleMute());
      click('pauseButton', () => this.pauseGame());
      click('resumeButton', () => this.resumeGame());
      click('restartFromPauseButton', () => this.startGame());
      click('pauseMenuButton', () => this.showMenu());
      click('retryButton', () => this.startGame());
      click('gameOverMenuButton', () => this.showMenu());
      click('victoryRetryButton', () => this.startGame());
      click('victoryMenuButton', () => this.showMenu());
      click('statsBackButton', () => this.showMenu());
      click('resetStatsButton', () => this.resetStats());

      window.addEventListener('resize', () => this.resize(), { passive: true });
      window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120), { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && (this.state === 'playing' || this.state === 'countdown')) this.pauseGame();
      });

      this.canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event), { passive: false });
      this.canvas.addEventListener('pointermove', (event) => this.onPointerMove(event), { passive: false });
      this.canvas.addEventListener('pointerup', (event) => this.onPointerUp(event), { passive: false });
      this.canvas.addEventListener('pointercancel', (event) => this.onPointerUp(event), { passive: false });
      this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    }

    resize() {
      const rect = this.root.getBoundingClientRect();
      this.width = Math.max(320, rect.width || window.innerWidth || 360);
      this.height = Math.max(480, rect.height || window.innerHeight || 640);
      const lowCoreDevice = Boolean(navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
      this.fastMode = this.width <= 760 || this.height <= 620 || lowCoreDevice;
      RENDER_FAST = this.fastMode;
      const pixelRatioCap = this.fastMode ? 1.25 : 1.75;
      this.dpr = Math.min(pixelRatioCap, Math.max(1, window.devicePixelRatio || 1));
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    screenElements() {
      return Object.values(this.screens);
    }

    hideScreens() {
      this.screenElements().forEach((screen) => screen.classList.add('hidden'));
    }

    showMenu() {
      this.state = 'menu';
      this.previousState = 'menu';
      this.hideScreens();
      this.screens.menu.classList.remove('hidden');
      this.hud.classList.add('hidden');
      this.countdownOverlay.classList.add('hidden');
      this.objects.length = 0;
      this.pieces.length = 0;
      this.particles.length = 0;
      this.texts.length = 0;
      this.clearLiveInput();
      this.refreshStatsUI();
    }

    showStats() {
      this.state = 'stats';
      this.hideScreens();
      this.hud.classList.add('hidden');
      this.countdownOverlay.classList.add('hidden');
      this.renderStatsGrid();
      this.screens.stats.classList.remove('hidden');
      this.clearLiveInput();
    }

    startGame() {
      this.hideScreens();
      this.hud.classList.remove('hidden');
      this.countdownOverlay.classList.remove('hidden');
      this.objects.length = 0;
      this.pieces.length = 0;
      this.particles.length = 0;
      this.texts.length = 0;
      this.clearLiveInput();
      this.spawnAccumulator = 0;
      this.nextSpawnMs = 1120;
      this.elapsed = 0;
      this.remaining = GAME_DURATION;
      this.score = 0;
      this.lives = STARTING_LIVES;
      this.currentCombo = 0;
      this.longestCombo = 0;
      this.bestSwipeCombo = 0;
      this.lastCutAt = 0;
      this.sessionFruitCut = 0;
      this.sessionBombHit = 0;
      this.sessionSliceAttempts = 0;
      this.sessionSuccessfulSliceAttempts = 0;
      this.sessionHits = 0;
      this.gameRecorded = false;
      this.screenShake = 0;
      this.screenShakePower = 0;
      this.countdownLeft = 3;
      this.lastCountdownShown = 4;
      this.state = 'countdown';
      this.updateHUD(true);
      this.updateCountdown(true);
    }

    pauseGame() {
      if (this.state !== 'playing' && this.state !== 'countdown') return;
      this.previousState = this.state;
      this.state = 'paused';
      this.hideScreens();
      this.screens.pause.classList.remove('hidden');
      this.countdownOverlay.classList.add('hidden');
      this.clearLiveInput();
    }

    resumeGame() {
      if (this.state !== 'paused') return;
      this.hideScreens();
      this.hud.classList.remove('hidden');
      this.state = this.previousState === 'countdown' ? 'countdown' : 'playing';
      if (this.state === 'countdown') this.countdownOverlay.classList.remove('hidden');
      this.lastFrame = performance.now();
    }

    resetStats() {
      const shouldReset = window.confirm('Reset all saved statistics?');
      if (!shouldReset) return;
      this.stats = defaultStats();
      saveJSON(STORAGE_KEY, this.stats);
      this.refreshStatsUI();
      this.renderStatsGrid();
    }

    toggleMute() {
      this.audio.toggleMute();
      this.updateMuteUI();
    }

    updateMuteUI() {
      const label = this.audio.muted ? 'Sound: Off' : 'Sound: On';
      this.dom.menuMuteButton.textContent = label;
      this.dom.hudMuteButton.textContent = this.audio.muted ? '🔇' : '🔊';
      this.dom.hudMuteButton.setAttribute('aria-label', this.audio.muted ? 'Unmute sounds' : 'Mute sounds');
    }

    refreshStatsUI() {
      this.dom.menuBestScore.textContent = formatNumber(this.stats.highestScore);
      this.dom.menuWins.textContent = formatNumber(this.stats.wins);
      this.dom.menuAccuracy.textContent = formatPercent(this.stats.accuracy);
    }

    renderStatsGrid() {
      const rows = [
        ['Highest Score', formatNumber(this.stats.highestScore)],
        ['Games Played', formatNumber(this.stats.gamesPlayed)],
        ['Wins', formatNumber(this.stats.wins)],
        ['Losses', formatNumber(this.stats.losses)],
        ['Winning Ratio', formatPercent(this.stats.winningRatio)],
        ['Accuracy', formatPercent(this.stats.accuracy)],
        ['Longest Combo', `${formatNumber(this.stats.longestCombo)}x`],
        ['Best Combo', `${formatNumber(this.stats.bestCombo)} fruit`],
        ['Fruit Cut', formatNumber(this.stats.fruitCut)],
        ['Bomb Hit', formatNumber(this.stats.bombHit)],
        ['Slice Attempts', formatNumber(this.stats.totalSliceAttempts)],
        ['Last Played', this.formatLastPlayed(this.stats.lastPlayed)]
      ];
      this.dom.statsGrid.innerHTML = rows.map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('');
    }

    formatLastPlayed(value) {
      if (!value || value === 'Never') return 'Never';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return 'Never';
      return date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    }

    loop(time) {
      if (!this.lastFrame) this.lastFrame = time;
      const dt = Math.min(MAX_DT, Math.max(0, (time - this.lastFrame) / 1000));
      this.lastFrame = time;
      this.backgroundTime += dt;

      if (this.state === 'playing') this.updatePlaying(dt);
      else if (this.state === 'countdown') this.updateCountdownState(dt);
      else this.updateNonPlaying(dt);

      this.render(time / 1000);
      requestAnimationFrame((nextTime) => this.loop(nextTime));
    }

    updateCountdownState(dt) {
      this.updateParticles(dt);
      this.updateTexts(dt);
      this.updateTrails();
      this.countdownLeft -= dt;
      this.updateCountdown(false);
      if (this.countdownLeft <= -0.25) {
        this.countdownOverlay.classList.add('hidden');
        this.state = 'playing';
        this.spawnWave(true);
      }
    }

    updateCountdown(force) {
      const number = Math.ceil(clamp(this.countdownLeft, 0, 3));
      const label = number <= 0 ? 'SLICE!' : String(number);
      if (force || this.lastCountdownShown !== number) {
        this.countdownNumber.textContent = label;
        this.lastCountdownShown = number;
        this.audio.playCountdown(number);
      }
    }

    updatePlaying(dt) {
      this.elapsed += dt;
      this.remaining = Math.max(0, GAME_DURATION - this.elapsed);
      this.spawnAccumulator += dt * 1000;
      const progress = clamp(this.elapsed / GAME_DURATION, 0, 1);
      if (this.spawnAccumulator >= this.nextSpawnMs) {
        this.spawnAccumulator = 0;
        this.spawnWave(false);
        const baseDelay = (this.fastMode ? 1320 : 1220) - progress * (this.fastMode ? 540 : 590);
        this.nextSpawnMs = rand(baseDelay * 0.82, baseDelay * 1.18);
      }

      this.updateObjects(dt);
      this.updateParticles(dt);
      this.updateTexts(dt);
      this.updateTrails();
      this.updateShake(dt);

      if (this.currentCombo > 0 && performance.now() - this.lastCutAt > COMBO_WINDOW_MS * 1.55) {
        this.currentCombo = 0;
      }

      if (this.remaining <= 0) {
        this.endGame(true, 'You survived every wave.');
        return;
      }

      if (this.lives <= 0) {
        this.endGame(false, 'Too many fruit escaped.');
        return;
      }

      this.updateHUD(false);
    }

    updateNonPlaying(dt) {
      this.updateParticles(dt);
      this.updateTexts(dt);
      this.updateTrails();
      this.updateShake(dt);
    }

    updateObjects(dt) {
      for (const obj of this.objects) obj.update(dt);
      for (const piece of this.pieces) piece.update(dt);

      const bottomLimit = this.height + 120;
      const sideLimit = 180;
      for (const obj of this.objects) {
        if (!obj.dead && obj.y - obj.radius > this.height + 42) {
          obj.dead = true;
          if (obj.kind === 'fruit' && !obj.sliced && !obj.missed) {
            obj.missed = true;
            this.loseLife(obj.x, this.height - 90);
          }
        }
        if (!obj.dead && (obj.x < -sideLimit || obj.x > this.width + sideLimit || obj.y > bottomLimit)) {
          obj.dead = true;
        }
      }

      this.objects = this.objects.filter((obj) => !obj.dead);
      this.pieces = this.pieces.filter((piece) => !piece.dead && piece.y < bottomLimit && piece.x > -sideLimit && piece.x < this.width + sideLimit);
    }

    updateParticles(dt) {
      for (const particle of this.particles) particle.update(dt);
      this.particles = this.particles.filter((particle) => !particle.dead);
      const particleLimit = this.fastMode ? 160 : 260;
      if (this.particles.length > particleLimit) this.particles.splice(0, this.particles.length - particleLimit);
    }

    updateTexts(dt) {
      for (const text of this.texts) text.update(dt);
      this.texts = this.texts.filter((text) => !text.dead);
      if (this.texts.length > 32) this.texts.splice(0, this.texts.length - 32);
    }

    updateTrails() {
      const now = performance.now();
      for (const [id, trail] of this.pointerTrails) {
        trail.points = trail.points.filter((point) => now - point.t <= TRAIL_LIFETIME_MS);
        if (!trail.active && trail.points.length === 0) this.pointerTrails.delete(id);
      }
    }

    updateShake(dt) {
      if (this.screenShake > 0) {
        this.screenShake = Math.max(0, this.screenShake - dt);
        this.screenShakePower *= Math.pow(0.0006, dt);
      }
    }

    spawnWave(opening) {
      const activeLimit = this.fastMode ? 8 : 12;
      if (this.objects.length >= activeLimit) return;
      const progress = clamp(this.elapsed / GAME_DURATION, 0, 1);
      let count = 1;

      if (!opening) {
        if (progress < 0.24) {
          count = 1;
        } else if (progress < 0.52) {
          count = 1 + (chance((progress - 0.24) / 0.28 * 0.42) ? 1 : 0);
        } else if (progress < 0.78) {
          count = 1 + (chance(0.52) ? 1 : 0) + (chance((progress - 0.52) / 0.26 * 0.32) ? 1 : 0);
        } else {
          count = 1 + (chance(0.72) ? 1 : 0) + (chance(0.54) ? 1 : 0) + (chance(this.fastMode ? 0.0 : 0.28) ? 1 : 0);
        }
      }

      const maxForTime = progress < 0.24 ? 1 : progress < 0.52 ? 2 : progress < 0.78 ? 3 : 4;
      const maxByDevice = this.fastMode || this.width < 440 ? 3 : 4;
      count = clamp(count, 1, Math.min(maxForTime, maxByDevice, activeLimit - this.objects.length));

      for (let i = 0; i < count; i += 1) this.spawnFruit(progress, i, count);

      const bombsActive = this.objects.filter((obj) => obj.kind === 'bomb').length;
      const bombLimit = this.fastMode ? 1 : 2;
      const bombChance = opening || progress < 0.16 ? 0 : 0.025 + (progress - 0.16) * 0.12;
      if (bombsActive < bombLimit && chance(bombChance)) this.spawnBomb(progress);
    }

    spawnFruit(progress, index, count) {
      const def = choose(FRUIT_TYPES);
      const margin = Math.max(54, this.width * 0.08);
      const spacing = count > 1 ? (this.width - margin * 2) / (count - 1) : 0;
      const baseX = count > 1 ? margin + spacing * index : rand(margin, this.width - margin);
      const x = clamp(baseX + rand(-45, 45), margin * 0.55, this.width - margin * 0.55);
      const y = this.height + def.radius + rand(20, 80);
      const centerBias = (this.width * 0.5 - x) * rand(0.42, 0.78);
      const vx = centerBias + rand(-82, 82) * (1 + progress * 0.18);
      const verticalBase = clamp(this.height * rand(1.0, 1.2 + progress * 0.06), 700, 1100);
      const vy = -verticalBase * def.speed * rand(0.92, 1.04 + progress * 0.06) - progress * 65;
      const scale = clamp(rand(0.9, 1.1) * (this.width < 430 ? 0.88 : 1), 0.76, 1.14);
      this.objects.push(new Fruit(def, x, y, vx, vy, scale));
    }

    spawnBomb(progress) {
      const margin = Math.max(60, this.width * 0.1);
      const x = rand(margin, this.width - margin);
      const y = this.height + BOMB_DEF.radius + rand(40, 100);
      const vx = (this.width * 0.5 - x) * rand(0.38, 0.68) + rand(-62, 62);
      const verticalBase = clamp(this.height * rand(0.94, 1.12 + progress * 0.04), 660, 1040);
      const vy = -verticalBase * BOMB_DEF.speed - progress * 55;
      const scale = clamp(rand(0.9, 1.08) * (this.width < 430 ? 0.88 : 1), 0.78, 1.1);
      this.objects.push(new Bomb(x, y, vx, vy, scale));
    }

    loseLife(x, y) {
      this.lives = Math.max(0, this.lives - 1);
      this.currentCombo = 0;
      this.texts.push(new FloatingText(clamp(x, 70, this.width - 70), clamp(y, 90, this.height - 70), '-1 LIFE', '#ff6374', 28));
      this.shake(0.26, 8);
      this.updateHUD(true);
    }

    onPointerDown(event) {
      if (this.state !== 'playing') return;
      event.preventDefault();
      this.audio.resume();
      const point = this.getPointerPoint(event);
      const trail = {
        active: true,
        counted: false,
        successful: false,
        totalDistance: 0,
        swipeHits: 0,
        points: [{ x: point.x, y: point.y, t: performance.now() }]
      };
      this.pointerTrails.set(event.pointerId, trail);
      try { this.canvas.setPointerCapture(event.pointerId); } catch (_error) {}
    }

    onPointerMove(event) {
      if (this.state !== 'playing') return;
      const trail = this.pointerTrails.get(event.pointerId);
      if (!trail || !trail.active) return;
      event.preventDefault();
      const point = this.getPointerPoint(event);
      const now = performance.now();
      const last = trail.points[trail.points.length - 1];
      const segmentLength = Math.hypot(point.x - last.x, point.y - last.y);
      if (segmentLength < 2.5) return;
      trail.totalDistance += segmentLength;
      trail.points.push({ x: point.x, y: point.y, t: now });
      if (trail.points.length > (this.fastMode ? 10 : 18)) trail.points.shift();
      if (!trail.counted && trail.totalDistance >= 22) {
        trail.counted = true;
        this.sessionSliceAttempts += 1;
      }
      if (segmentLength >= 5) this.checkSlashSegment(last.x, last.y, point.x, point.y, trail);
    }

    onPointerUp(event) {
      const trail = this.pointerTrails.get(event.pointerId);
      if (!trail) return;
      event.preventDefault();
      trail.active = false;
      if (trail.swipeHits > this.bestSwipeCombo) this.bestSwipeCombo = trail.swipeHits;
      try { this.canvas.releasePointerCapture(event.pointerId); } catch (_error) {}
    }

    clearLiveInput() {
      for (const [id, trail] of this.pointerTrails) {
        trail.active = false;
        try { this.canvas.releasePointerCapture(id); } catch (_error) {}
      }
      this.pointerTrails.clear();
    }

    getPointerPoint(event) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * (this.width / rect.width),
        y: (event.clientY - rect.top) * (this.height / rect.height)
      };
    }

    checkSlashSegment(ax, ay, bx, by, trail) {
      if (this.state !== 'playing') return;
      const slashAngle = Math.atan2(by - ay, bx - ax);
      const candidates = this.objects.slice();
      for (const obj of candidates) {
        if (obj.dead || obj.sliced) continue;
        const hitRadius = obj.kind === 'bomb' ? obj.radius * 0.92 : obj.radius * 0.88;
        if (distanceToSegment(obj.x, obj.y, ax, ay, bx, by) <= hitRadius) {
          if (!trail.counted) {
            trail.counted = true;
            this.sessionSliceAttempts += 1;
          }
          if (obj.kind === 'bomb') {
            this.hitBomb(obj);
            return;
          }
          this.sliceFruit(obj, slashAngle, trail);
        }
      }
    }

    sliceFruit(fruit, slashAngle, trail) {
      if (fruit.dead || fruit.sliced) return;
      fruit.sliced = true;
      fruit.dead = true;
      trail.swipeHits += 1;
      if (!trail.successful) {
        trail.successful = true;
        this.sessionSuccessfulSliceAttempts += 1;
      }
      if (trail.swipeHits > this.bestSwipeCombo) this.bestSwipeCombo = trail.swipeHits;
      this.sessionFruitCut += 1;
      this.sessionHits += 1;

      const now = performance.now();
      if (now - this.lastCutAt <= COMBO_WINDOW_MS) this.currentCombo += 1;
      else this.currentCombo = 1;
      this.lastCutAt = now;
      this.longestCombo = Math.max(this.longestCombo, this.currentCombo);

      const comboMultiplier = 1 + Math.min(1.6, Math.max(0, this.currentCombo - 1) * 0.14);
      const gain = Math.round(fruit.def.score * comboMultiplier);
      this.score += gain;

      const normal = slashAngle + Math.PI / 2;
      const splitSpeed = rand(135, 210);
      for (const side of [-1, 1]) {
        const vx = fruit.vx * 0.72 + Math.cos(normal) * splitSpeed * side + rand(-45, 45);
        const vy = fruit.vy * 0.62 + Math.sin(normal) * splitSpeed * side - rand(40, 140);
        const piece = new FruitPiece(
          fruit.def,
          fruit.x + Math.cos(normal) * side * fruit.radius * 0.18,
          fruit.y + Math.sin(normal) * side * fruit.radius * 0.18,
          vx,
          vy,
          fruit.radius,
          fruit.rotation,
          fruit.rotationSpeed + side * rand(2.5, 5.5),
          side,
          slashAngle
        );
        this.pieces.push(piece);
      }

      this.spawnJuice(fruit.x, fruit.y, fruit.def.juice, fruit.radius, slashAngle);
      this.texts.push(new FloatingText(fruit.x, fruit.y - fruit.radius * 0.9, `+${gain}`, '#ffd76a', clamp(fruit.radius * 0.72, 20, 34)));
      if (this.currentCombo >= 3) {
        this.texts.push(new FloatingText(fruit.x, fruit.y - fruit.radius * 1.7, `${this.currentCombo}x COMBO`, '#ff62ce', clamp(fruit.radius * 0.64, 19, 30)));
        this.audio.playCombo(this.currentCombo);
      } else {
        this.audio.playSlice();
      }
      this.updateHUD(true);
    }

    hitBomb(bomb) {
      if (bomb.dead) return;
      bomb.dead = true;
      bomb.sliced = true;
      this.sessionBombHit += 1;
      this.spawnExplosion(bomb.x, bomb.y, bomb.radius);
      this.shake(0.78, 28);
      this.audio.playExplosion();
      this.endGame(false, 'A bomb exploded. Avoid bombs next run.');
    }

    spawnJuice(x, y, color, radius, angle) {
      const count = Math.round(this.fastMode ? clamp(radius * 0.34, 8, 16) : clamp(radius * 0.46, 12, 24));
      for (let i = 0; i < count; i += 1) {
        const spread = angle + rand(-1.2, 1.2) + (chance(0.5) ? Math.PI : 0);
        const speed = rand(80, 360);
        this.particles.push(new Particle(
          x + rand(-radius * 0.25, radius * 0.25),
          y + rand(-radius * 0.25, radius * 0.25),
          Math.cos(spread) * speed + rand(-45, 45),
          Math.sin(spread) * speed + rand(-120, 60),
          rand(2.2, 5.8),
          color,
          rand(0.45, 0.92),
          chance(0.25) ? 'spark' : 'circle'
        ));
      }
    }

    spawnExplosion(x, y, radius) {
      const colors = ['#ff3f2f', '#ff8a1f', '#ffd75f', '#4a5365', '#1e2430'];
      const explosionCount = this.fastMode ? 42 : 62;
      for (let i = 0; i < explosionCount; i += 1) {
        const angle = rand(0, TWO_PI);
        const speed = rand(120, 720);
        this.particles.push(new Particle(
          x,
          y,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          rand(2.2, 8.5),
          choose(colors),
          rand(0.42, 1.15),
          chance(0.48) ? 'spark' : 'circle'
        ));
      }
      this.texts.push(new FloatingText(x, y - radius * 1.2, 'BOOM!', '#ff4d5f', 44));
    }

    shake(duration, power) {
      this.screenShake = Math.max(this.screenShake, duration);
      this.screenShakePower = Math.max(this.screenShakePower, power);
    }

    endGame(victory, reason) {
      if (this.gameRecorded) return;
      this.gameRecorded = true;
      this.state = victory ? 'victory' : 'gameover';
      this.clearLiveInput();
      this.countdownOverlay.classList.add('hidden');
      this.hud.classList.add('hidden');
      this.recordStats(victory);
      this.hideScreens();

      if (victory) {
        this.dom.victoryScore.textContent = formatNumber(this.score);
        this.dom.victoryCombo.textContent = `${formatNumber(this.longestCombo)}x`;
        const runAccuracy = this.sessionSliceAttempts > 0 ? Math.round((this.sessionSuccessfulSliceAttempts / this.sessionSliceAttempts) * 100) : 0;
        this.dom.victoryAccuracy.textContent = formatPercent(runAccuracy);
        this.screens.victory.classList.remove('hidden');
        this.audio.playVictory();
      } else {
        this.dom.gameOverReason.textContent = reason;
        this.dom.gameOverScore.textContent = formatNumber(this.score);
        this.dom.gameOverCombo.textContent = `${formatNumber(this.longestCombo)}x`;
        this.dom.gameOverFruit.textContent = formatNumber(this.sessionFruitCut);
        this.screens.gameover.classList.remove('hidden');
        if (this.sessionBombHit === 0) this.audio.playGameOver();
      }
      this.refreshStatsUI();
    }

    recordStats(victory) {
      const stats = { ...defaultStats(), ...this.stats };
      stats.gamesPlayed += 1;
      if (victory) stats.wins += 1;
      else stats.losses += 1;
      stats.highestScore = Math.max(stats.highestScore, this.score);
      stats.fruitCut += this.sessionFruitCut;
      stats.bombHit += this.sessionBombHit;
      stats.totalSliceAttempts += this.sessionSliceAttempts;
      stats.totalSuccessfulSliceAttempts += this.sessionSuccessfulSliceAttempts;
      stats.longestCombo = Math.max(stats.longestCombo, this.longestCombo);
      stats.bestCombo = Math.max(stats.bestCombo, this.bestSwipeCombo);
      stats.winningRatio = stats.gamesPlayed > 0 ? Math.round((stats.wins / stats.gamesPlayed) * 100) : 0;
      stats.accuracy = stats.totalSliceAttempts > 0 ? Math.round((stats.totalSuccessfulSliceAttempts / stats.totalSliceAttempts) * 100) : 0;
      stats.lastPlayed = new Date().toISOString();
      this.stats = stats;
      saveJSON(STORAGE_KEY, stats);
    }

    updateHUD(force) {
      const timer = Math.ceil(this.remaining);
      const combo = this.currentCombo > 0 ? `${this.currentCombo}x` : '0x';
      const lives = '♥ '.repeat(this.lives).trim() || '—';
      const values = {
        score: this.score,
        timer,
        combo,
        lives
      };
      if (force || this.lastHud.score !== values.score) this.dom.score.textContent = formatNumber(values.score);
      if (force || this.lastHud.timer !== values.timer) this.dom.timer.textContent = String(values.timer);
      if (force || this.lastHud.combo !== values.combo) this.dom.combo.textContent = values.combo;
      if (force || this.lastHud.lives !== values.lives) this.dom.lives.textContent = values.lives;
      this.lastHud = values;
    }

    render(time) {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      this.drawAmbient(ctx, time);

      ctx.save();
      if (this.screenShake > 0) {
        const p = this.screenShakePower * (this.screenShake / Math.max(0.001, this.screenShake + 0.18));
        ctx.translate(rand(-p, p), rand(-p, p));
      }

      for (const piece of this.pieces) piece.draw(ctx);
      for (const obj of this.objects) obj.draw(ctx, time);
      for (const particle of this.particles) particle.draw(ctx);
      for (const text of this.texts) text.draw(ctx);
      this.drawTrails(ctx);
      ctx.restore();
    }

    drawAmbient(ctx, time) {
      ctx.save();
      if (this.fastMode) {
        const glowFast = ctx.createRadialGradient(this.width * 0.5, this.height * 0.42, 0, this.width * 0.5, this.height * 0.42, Math.max(this.width, this.height) * 0.62);
        glowFast.addColorStop(0, 'rgba(109,246,255,0.055)');
        glowFast.addColorStop(0.55, 'rgba(255,98,206,0.022)');
        glowFast.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glowFast;
        ctx.fillRect(0, 0, this.width, this.height);
        ctx.restore();
        return;
      }
      ctx.globalAlpha = 0.2;
      const gridSize = Math.max(64, Math.min(100, this.width / 5));
      ctx.strokeStyle = 'rgba(109,246,255,0.08)';
      ctx.lineWidth = 1;
      const offset = (time * 14) % gridSize;
      for (let x = -gridSize + offset; x < this.width + gridSize; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + this.height * 0.22, this.height);
        ctx.stroke();
      }
      for (let y = -gridSize + offset; y < this.height + gridSize; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(this.width, y + this.width * 0.22);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const glow = ctx.createRadialGradient(this.width * 0.5, this.height * 0.42, 0, this.width * 0.5, this.height * 0.42, Math.max(this.width, this.height) * 0.68);
      glow.addColorStop(0, 'rgba(109,246,255,0.08)');
      glow.addColorStop(0.45, 'rgba(255,98,206,0.035)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    drawTrails(ctx) {
      const now = performance.now();
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const trail of this.pointerTrails.values()) {
        const points = trail.points;
        if (points.length < 2) continue;
        for (let i = 1; i < points.length; i += 1) {
          const a = points[i - 1];
          const b = points[i];
          const age = now - b.t;
          const alpha = clamp(1 - age / TRAIL_LIFETIME_MS, 0, 1);
          const width = (this.fastMode ? 11 : 18) * alpha + 2;
          const gradient = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
          gradient.addColorStop(0, `rgba(109,246,255,${0.04 * alpha})`);
          gradient.addColorStop(0.5, `rgba(255,255,255,${0.86 * alpha})`);
          gradient.addColorStop(1, `rgba(255,98,206,${0.22 * alpha})`);
          ctx.strokeStyle = gradient;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    new Game();
  });
})();
