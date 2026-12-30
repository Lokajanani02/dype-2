(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const statusText = document.getElementById("statusText");

  // Lightweight procedural Web Audio API sound effects (no external files)
  let audioCtx = null;
  let soundMuted = false;
  let lastRotTick = 0;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freqStart, freqEnd, duration, type = "sine", vol = 0.08) {
    if (soundMuted || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, freqEnd),
        audioCtx.currentTime + duration
      );
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {}
  }

  function sfxRotate() {
    const now = performance.now();
    if (now - lastRotTick < 95) return;
    lastRotTick = now;
    playTone(135, 90, 0.045, "triangle", 0.045);
  }

  function sfxFire() {
    playTone(260, 75, 0.16, "sawtooth", 0.06);
  }

  function sfxCollision() {
    playTone(140, 38, 0.24, "square", 0.09);
  }

  function sfxScan() {
    playTone(620, 880, 0.12, "sine", 0.065);
  }

  function sfxLevelComplete() {
    playTone(440, 554, 0.14, "sine", 0.08);
    setTimeout(() => playTone(554, 659, 0.16, "sine", 0.08), 110);
    setTimeout(() => playTone(659, 880, 0.28, "sine", 0.09), 230);
  }

  function sfxFailure() {
    playTone(240, 150, 0.22, "sawtooth", 0.08);
    setTimeout(() => playTone(150, 68, 0.42, "sawtooth", 0.09), 180);
  }

  const W = canvas.width;
  const H = canvas.height;

  // Game state
  const state = {
    mode: "title", // "title" | "playing" | "paused" | "transition" | "levelcomplete" | "win" | "gameover"
    level: 1,
    transitionTimer: 0,
    transitionPhase: "",
    score: 0,
    highScore: Number(localStorage.getItem("dynamicPeriscopeHigh") || 0),
    wave: 1,
    hull: 100,
    combo: 0,
    time: 0,
    shake: 0,
    flash: 0,
    spawnTimer: 0,
    fireCooldown: 0,
    ammo: 6,
    maxAmmo: 6,
    reloadTimer: 0,
    kills: 0,
    periscope: {
      x: W / 2,
      y: H / 2,
      targetX: W / 2,
      targetY: H / 2,
      radius: 135,
      targetRadius: 135,
      minRadius: 85,
      maxRadius: 210,
      zoom: 1.0,
    },
    player: {
      x: 112,
      baseY: 315,
      y: 315,
      vx: 0,
      vy: 0,
      aimAngle: 0,
      recoil: 0,
      bubbleTimer: 0,
      moveAmount: 0,
      bodyTilt: 0,
      flipperPhase: 0,
      scopeActivity: 0,
      wheelAngle: 0,
      wheelSpeed: 0,
      torque: 0,
      hitCooldown: 0,
    },
  };

  const keys = new Set();
  const entities = [];
  const torpedoes = [];
  const particles = [];
  const ripples = [];
  const bubbles = [];
  const sediment = [];
  const hudMeters = { hull: state.hull, torque: state.player.torque };

  // Industrial hydroelectric turbine environment layout
  const leftWall = [
    [0, 0], [88, 0], [72, 75], [96, 155], [64, 240],
    [84, 330], [58, 415], [92, 505], [116, 600], [0, 600],
  ];
  const leftWallInner = [
    [0, 0], [52, 0], [44, 90], [64, 175], [38, 270],
    [54, 360], [34, 460], [66, 545], [78, 600], [0, 600],
  ];
  const rightWall = [
    [W, 0], [W - 92, 0], [W - 70, 82], [W - 98, 170], [W - 62, 265],
    [W - 88, 355], [W - 60, 445], [W - 96, 525], [W - 122, 600], [W, 600],
  ];
  const rightWallInner = [
    [W, 0], [W - 54, 0], [W - 42, 95], [W - 62, 185], [W - 36, 285],
    [W - 56, 375], [W - 34, 470], [W - 64, 550], [W - 82, 600], [W, 600],
  ];

  const turbines = [
    { x: 245, y: 295, r: 74, blades: 6, speed: 0.72, dir: 1 },
    { x: 755, y: 295, r: 74, blades: 6, speed: 0.65, dir: -1 },
  ];

  const pipes = [
    { x: 0, y: 112, w: W, h: 18, rivets: true, flow: true },
    { x: 0, y: 472, w: W, h: 24, rivets: true, flow: true },
    { x: 116, y: 0, w: 28, h: H, rivets: true, flow: false },
    { x: 856, y: 0, w: 28, h: H, rivets: true, flow: false },
    { x: 488, y: 396, w: 24, h: 204, rivets: false, flow: true },
  ];

  const beacons = [
    { x: 130, y: 121, color: "#3be8d0", phase: 0.4 },
    { x: 870, y: 121, color: "#f5c542", phase: 2.1 },
    { x: 130, y: 484, color: "#f5c542", phase: 3.7 },
    { x: 870, y: 484, color: "#3be8d0", phase: 5.2 },
    { x: 500, y: 484, color: "#52ffd8", phase: 1.3 },
    { x: 245, y: 208, color: "#52ffd8", phase: 0.9 },
    { x: 755, y: 208, color: "#52ffd8", phase: 2.8 },
  ];

  const silhouettes = [
    { x: 165, y: 512, w: 120, h: 88 },
    { x: 345, y: 528, w: 105, h: 72 },
    { x: 550, y: 504, w: 138, h: 96 },
    { x: 718, y: 518, w: 112, h: 82 },
  ];

  // Safe corridor detection bands
  const corridors = [
    { id: 0, label: "UPPER", y: 138, h: 102 },
    { id: 1, label: "CENTER", y: 248, h: 104 },
    { id: 2, label: "LOWER", y: 360, h: 102 },
  ];
  let safeCorridorIndex = 1;
  let detectedCorridor = null;

  // Patrolling sentries (Level 1 uses first 2; Level 2 adds 2 more)
  const sentries = [
    {
      x: 245,
      startX: 245,
      y: 295,
      minX: 175,
      maxX: 315,
      baseY: 295,
      speed: 42,
      dir: 1,
      startDir: 1,
      visionRange: 128,
      halfAngle: 0.3,
      alert: false,
      alertCooldown: 0,
      bobPhase: 0,
      minLevel: 1,
    },
    {
      x: 755,
      startX: 755,
      y: 295,
      minX: 685,
      maxX: 825,
      baseY: 295,
      speed: 38,
      dir: -1,
      startDir: -1,
      visionRange: 128,
      halfAngle: 0.3,
      alert: false,
      alertCooldown: 0,
      bobPhase: 2.1,
      minLevel: 1,
    },
    {
      x: 470,
      startX: 470,
      y: 192,
      minX: 360,
      maxX: 640,
      baseY: 192,
      speed: 68,
      dir: 1,
      startDir: 1,
      visionRange: 132,
      halfAngle: 0.32,
      alert: false,
      alertCooldown: 0,
      bobPhase: 1.0,
      minLevel: 2,
    },
    {
      x: 530,
      startX: 530,
      y: 408,
      minX: 360,
      maxX: 640,
      baseY: 408,
      speed: 68,
      dir: -1,
      startDir: -1,
      visionRange: 132,
      halfAngle: 0.32,
      alert: false,
      alertCooldown: 0,
      bobPhase: 3.4,
      minLevel: 2,
    },
  ];

  // Level 2 split-corridor steel divider & baffle obstacles
  const level2Obstacles = [
    { x: 350, y: 268, w: 300, h: 64, label: "BULKHEAD" },
    { x: 255, y: 152, w: 28, h: 68, label: "" },
    { x: 710, y: 380, w: 28, h: 68, label: "" },
  ];

  // Level 2 dual-target spotlight scan tracking
  let dualScan = { upper: false, lower: false };

  function initAmbient() {
    bubbles.length = 0;
    sediment.length = 0;
    for (let i = 0; i < 42; i++) {
      bubbles.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 3.5,
        speed: 14 + Math.random() * 32,
        drift: Math.random() * Math.PI * 2,
      });
    }
    for (let i = 0; i < 65; i++) {
      sediment.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.6 + Math.random() * 1.4,
        vx: -8 - Math.random() * 14,
        vy: 3 + Math.random() * 6,
        a: 0.08 + Math.random() * 0.18,
        drift: Math.random() * Math.PI * 2,
      });
    }
  }

  function resetGame(targetLevel = 1) {
    keys.clear();
    state.mode = "playing";
    state.level = targetLevel;
    state.transitionTimer = 0;
    state.transitionPhase = "";
    if (targetLevel === 1) {
      state.score = 0;
    }
    state.wave = targetLevel;
    state.hull = 100;
    state.combo = 0;
    state.shake = 0;
    state.flash = 0;
    state.spawnTimer = 0.6;
    state.fireCooldown = 0;
    state.ammo = state.maxAmmo;
    state.reloadTimer = 0;
    state.kills = 0;
    entities.length = 0;
    torpedoes.length = 0;
    particles.length = 0;
    ripples.length = 0;
    state.periscope.x = W / 2;
    state.periscope.y = H / 2;
    state.periscope.targetX = W / 2;
    state.periscope.targetY = H / 2;
    state.periscope.radius = 135;
    state.periscope.targetRadius = 135;
    state.player.x = 112;
    state.player.baseY = 315;
    state.player.y = 315;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.aimAngle = 0;
    state.player.recoil = 0;
    state.player.bubbleTimer = 0;
    state.player.moveAmount = 0;
    state.player.bodyTilt = 0;
    state.player.flipperPhase = 0;
    state.player.scopeActivity = 0;
    state.player.wheelAngle = 0;
    state.player.wheelSpeed = 0;
    state.player.torque = 0;
    state.player.hitCooldown = 0;
    state.periscope.zoom =
      1 +
      ((state.periscope.maxRadius - state.periscope.radius) /
        (state.periscope.maxRadius - state.periscope.minRadius)) *
        1.4;
    safeCorridorIndex =
      targetLevel === 2 ? (Math.random() < 0.5 ? 0 : 2) : Math.floor(Math.random() * corridors.length);
    detectedCorridor = null;
    dualScan = { upper: false, lower: false };
    for (const s of sentries) {
      s.x = s.startX;
      s.dir = s.startDir;
      s.alert = false;
      s.alertCooldown = 0;
    }
    statusText.textContent =
      targetLevel === 2
        ? "LEVEL 2 // SPLIT CORRIDORS ACTIVE"
        : "ACTIVE SCAN // WEAPONS HOT";
  }

  function spawnEntity() {
    const roll = Math.random();
    const waveBoost = 1 + (state.wave - 1) * 0.14;
    if (roll < 0.56) {
      // Hostile submarine
      const fromLeft = Math.random() < 0.5;
      const depthY = 160 + Math.random() * 270;
      entities.push({
        kind: "sub",
        x: fromLeft ? -70 : W + 70,
        y: depthY,
        vx: (fromLeft ? 1 : -1) * (58 + Math.random() * 42) * waveBoost,
        vy: 0,
        w: 76,
        h: 26,
        hp: 1,
        points: 120,
        dir: fromLeft ? 1 : -1,
        bob: Math.random() * Math.PI * 2,
      });
    } else if (roll < 0.84) {
      // Naval mine
      const fromLeft = Math.random() < 0.5;
      entities.push({
        kind: "mine",
        x: fromLeft ? -35 : W + 35,
        y: 135 + Math.random() * 310,
        vx: (fromLeft ? 1 : -1) * (34 + Math.random() * 22) * waveBoost,
        vy: 0,
        r: 20,
        hp: 1,
        points: 90,
        bob: Math.random() * Math.PI * 2,
      });
    } else {
      // High-value industrial data pod
      const fromLeft = Math.random() < 0.5;
      entities.push({
        kind: "pod",
        x: fromLeft ? -40 : W + 40,
        y: 140 + Math.random() * 290,
        vx: (fromLeft ? 1 : -1) * (88 + Math.random() * 38) * waveBoost,
        vy: 0,
        r: 18,
        hp: 1,
        points: 250,
        bob: Math.random() * Math.PI * 2,
      });
    }
  }

  function spawnExplosion(x, y, color, count = 20) {
    ripples.push({ x, y, r: 8, maxR: 72, alpha: 0.9, color });
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 170;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9,
        r: 2 + Math.random() * 4,
        color,
      });
    }
  }

  function fireTorpedo() {
    if (state.mode !== "playing") return;
    if (state.fireCooldown > 0 || state.ammo <= 0) return;

    const nozzleDist = 42;
    const startX = state.player.x + 12 + Math.cos(state.player.aimAngle) * nozzleDist;
    const startY = state.player.y - 4 + Math.sin(state.player.aimAngle) * nozzleDist;
    const tx = state.periscope.x;
    const ty = state.periscope.y;
    const dx = tx - startX;
    const dy = ty - startY;
    const len = Math.hypot(dx, dy) || 1;
    const speed = 560;

    torpedoes.push({
      x: startX,
      y: startY,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      targetX: tx,
      targetY: ty,
      life: 1.8,
    });

    state.ammo -= 1;
    state.fireCooldown = 0.22;
    state.player.recoil = 8;
    state.player.scopeActivity = Math.max(state.player.scopeActivity, 0.85);
    state.shake = Math.max(state.shake, 4);
    sfxFire();
    ripples.push({
      x: startX,
      y: startY,
      r: 6,
      maxR: 38,
      alpha: 0.65,
      color: "#3be8d0",
    });
  }

  function beginLevel2Transition() {
    state.mode = "transition";
    state.transitionPhase = "fadeout";
    state.transitionTimer = 0.7;
    statusText.textContent = "DESCENDING // RECONFIGURING SPLIT CORRIDORS";
  }

  // Input listeners
  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    const targetX = (e.clientX - rect.left) * scaleX;
    const targetY = (e.clientY - rect.top) * scaleY;
    const movement = Math.hypot(
      targetX - state.periscope.targetX,
      targetY - state.periscope.targetY
    );
    state.periscope.targetX = targetX;
    state.periscope.targetY = targetY;
    state.player.scopeActivity = Math.max(
      state.player.scopeActivity,
      Math.min(1, movement / 28)
    );
  });

  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    ensureAudio();
    if (state.mode === "title" || state.mode === "gameover" || state.mode === "win") {
      resetGame(1);
    } else if (state.mode === "levelcomplete") {
      beginLevel2Transition();
    } else if (state.mode === "playing") {
      fireTorpedo();
    }
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      state.player.scopeActivity = Math.max(state.player.scopeActivity, 0.55);
      state.periscope.targetRadius = Math.max(
        state.periscope.minRadius,
        Math.min(state.periscope.maxRadius, state.periscope.targetRadius + e.deltaY * 0.14)
      );
    },
    { passive: false }
  );

  window.addEventListener("keydown", (e) => {
    ensureAudio();
    const k = e.key.toLowerCase();
    keys.add(k);

    if (e.repeat && ["m", "p", "escape", "r"].includes(k)) return;

    if (k === "m") {
      soundMuted = !soundMuted;
      statusText.textContent = soundMuted ? "AUDIO MUTED" : "AUDIO ACTIVE";
      return;
    }

    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
      e.preventDefault();
    }

    if (k === "p" || k === "escape") {
      if (state.mode === "playing") {
        state.mode = "paused";
        statusText.textContent = "PAUSED // PRESS P OR ESC TO RESUME";
      } else if (state.mode === "paused") {
        state.mode = "playing";
        statusText.textContent = "ACTIVE SCAN // WEAPONS HOT";
      }
      return;
    }

    if (k === " " || k === "enter") {
      if (state.mode === "title" || state.mode === "gameover" || state.mode === "win") {
        resetGame(1);
      } else if (state.mode === "levelcomplete") {
        beginLevel2Transition();
      } else if (k === " " && state.mode === "playing") {
        fireTorpedo();
      }
    }

    if (k === "r") {
      resetGame(state.level || 1);
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
  });

  function update(dt) {
    if (state.mode !== "paused") state.time += dt;
    const meterEase = 1 - Math.exp(-12 * dt);
    hudMeters.hull += (state.hull - hudMeters.hull) * meterEase;
    hudMeters.torque += (state.player.torque - hudMeters.torque) * meterEase;

    if (state.mode === "transition") {
      state.transitionTimer -= dt;
      if (state.transitionTimer <= 0 && state.transitionPhase === "fadeout") {
        resetGame(2);
        state.mode = "transition";
        state.transitionPhase = "intro";
        state.transitionTimer = 3;
      } else if (state.transitionTimer <= 0 && state.transitionPhase === "intro") {
        state.mode = "playing";
        state.transitionPhase = "";
        statusText.textContent = "LEVEL 2 // SPLIT CORRIDORS ACTIVE";
      }
      return;
    }
    if (state.mode === "paused") return;

    // Ambient bubbles & sediment always move
    for (const b of bubbles) {
      b.y -= b.speed * dt;
      b.x += Math.sin(state.time * 1.4 + b.drift) * 10 * dt;
      if (b.y < -10) {
        b.y = H + 10;
        b.x = Math.random() * W;
      }
    }
    for (const s of sediment) {
      s.x += (s.vx + Math.sin(state.time * 0.65 + s.drift) * 3.5) * dt;
      s.y += (s.vy + Math.cos(state.time * 0.48 + s.drift) * 1.5) * dt;
      if (s.x < -5) s.x = W + 5;
      if (s.y > H + 5) s.y = -5;
    }

    // Smooth player explorer movement with WASD & Arrow keys
    const p = state.player;
    let moveX = 0;
    let moveY = 0;
    if (keys.has("arrowleft") || keys.has("a")) moveX -= 1;
    if (keys.has("arrowright") || keys.has("d")) moveX += 1;
    if (keys.has("arrowup") || keys.has("w")) moveY -= 1;
    if (keys.has("arrowdown") || keys.has("s")) moveY += 1;

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      moveX /= len;
      moveY /= len;
    }

    const playerSpeed = 240;
    const accel = 1 - Math.exp(-10 * dt);
    p.vx += (moveX * playerSpeed - p.vx) * accel;
    p.vy += (moveY * playerSpeed - p.vy) * accel;

    p.x += p.vx * dt;
    p.baseY += p.vy * dt;

    // Keep player strictly within playable chamber (solid rocky walls & pipes)
    const marginLeft = 104;
    const marginRight = 110;
    const marginTop = 152;
    const marginBottom = 152;
    p.x = Math.max(marginLeft, Math.min(W - marginRight, p.x));
    p.baseY = Math.max(marginTop, Math.min(H - marginBottom, p.baseY));

    // Solid obstacle collision for Level 2 split-corridor bulkhead & baffles
    if (state.level === 2) {
      const pr = 18;
      for (const ob of level2Obstacles) {
        const closestX = Math.max(ob.x, Math.min(p.x, ob.x + ob.w));
        const closestY = Math.max(ob.y, Math.min(p.baseY, ob.y + ob.h));
        const dx = p.x - closestX;
        const dy = p.baseY - closestY;
        const dist = Math.hypot(dx, dy);
        if (dist < pr) {
          if (Math.abs(dx) > Math.abs(dy)) {
            p.x = dx >= 0 ? ob.x + ob.w + pr : ob.x - pr;
            p.vx = 0;
          } else {
            p.baseY = dy >= 0 ? ob.y + ob.h + pr : ob.y - pr;
            p.vy = 0;
          }
        }
      }
    }

    if (keys.has("q") || keys.has("-")) {
      p.scopeActivity = Math.max(p.scopeActivity, 0.25);
      state.periscope.targetRadius = Math.max(
        state.periscope.minRadius,
        state.periscope.targetRadius - 120 * dt
      );
    }
    if (keys.has("e") || keys.has("=")) {
      p.scopeActivity = Math.max(p.scopeActivity, 0.25);
      state.periscope.targetRadius = Math.min(
        state.periscope.maxRadius,
        state.periscope.targetRadius + 120 * dt
      );
    }

    // Clamp periscope
    state.periscope.targetX = Math.max(40, Math.min(W - 40, state.periscope.targetX));
    state.periscope.targetY = Math.max(40, Math.min(H - 40, state.periscope.targetY));

    const smooth = 1 - Math.exp(-14 * dt);
    state.periscope.x += (state.periscope.targetX - state.periscope.x) * smooth;
    state.periscope.y += (state.periscope.targetY - state.periscope.y) * smooth;
    state.periscope.radius += (state.periscope.targetRadius - state.periscope.radius) * smooth;
    state.periscope.zoom =
      1 + ((state.periscope.maxRadius - state.periscope.radius) / (state.periscope.maxRadius - state.periscope.minRadius)) * 1.4;

    // Ease visual motion separately so the movement controls remain unchanged.
    const movement = Math.min(1, Math.hypot(p.vx, p.vy) / playerSpeed);
    p.moveAmount += (movement - p.moveAmount) * (1 - Math.exp(-8 * dt));
    const targetTilt = Math.max(
      -0.1,
      Math.min(0.1, (p.vx / playerSpeed) * 0.035 - (p.vy / playerSpeed) * 0.075)
    );
    p.bodyTilt += (targetTilt - p.bodyTilt) * (1 - Math.exp(-7 * dt));
    p.flipperPhase += (5.2 + p.moveAmount * 8) * dt;
    p.scopeActivity *= Math.exp(-5 * dt);

    // Update player explorer floating, aim tracking & breathing bubbles
    p.y = Math.max(
      marginTop,
      Math.min(
        H - marginBottom,
        p.baseY +
          Math.sin(state.time * 1.9) * 5 +
          Math.sin(state.time * 3.1) * p.moveAmount * 1.4
      )
    );
    const targetAngle = Math.atan2(
      state.periscope.y - (p.y - 4),
      Math.max(40, state.periscope.x - (p.x + 12))
    );
    const clampedAngle = Math.max(-0.95, Math.min(0.95, targetAngle));
    p.aimAngle += (clampedAngle - p.aimAngle) * (1 - Math.exp(-10 * dt));
    if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - 28 * dt);

    // Smooth keyboard flywheel rotation with inertia (Z/J: anticlockwise, X/L: clockwise)
    let wheelInput = 0;
    if (keys.has("z") || keys.has("j")) wheelInput -= 1;
    if (keys.has("x") || keys.has("l")) wheelInput += 1;

    const prevWheelSpeed = p.wheelSpeed;
    const maxWheelSpeed = 9.5;
    if (wheelInput !== 0) {
      p.wheelSpeed += wheelInput * 18 * dt;
      p.wheelSpeed = Math.max(-maxWheelSpeed, Math.min(maxWheelSpeed, p.wheelSpeed));
      sfxRotate();
    } else {
      // Natural mechanical damping when coasting
      p.wheelSpeed *= Math.exp(-2.8 * dt);
      if (Math.abs(p.wheelSpeed) < 0.02) p.wheelSpeed = 0;
    }
    p.wheelAngle += (p.wheelSpeed + p.recoil * 0.35) * dt;

    // Backspin torque system: increases on rapid rotation/reversal, decays during controlled movement
    const speedRatio = Math.abs(p.wheelSpeed) / maxWheelSpeed;
    const accelRate = Math.abs(p.wheelSpeed - prevWheelSpeed) / Math.max(dt, 0.001);
    const reversing = wheelInput !== 0 && Math.sign(wheelInput) !== Math.sign(prevWheelSpeed) && Math.abs(prevWheelSpeed) > 1.2;

    if (speedRatio > 0.5 || reversing || accelRate > 14) {
      const gain = (speedRatio * 26 + (reversing ? 36 : 0) + (accelRate > 14 ? 8 : 0)) * dt;
      p.torque = Math.min(100, p.torque + gain);
    } else {
      // Controlled or low-speed movement reduces torque smoothly
      const drain = (wheelInput === 0 ? 36 : 22) * dt;
      p.torque = Math.max(0, p.torque - drain);
    }
    if (p.torque > 78 && Math.abs(p.wheelSpeed) > 2.2) {
      state.shake = Math.max(state.shake, 1.0);
    }

    p.bubbleTimer -= dt;
    if (p.bubbleTimer <= 0) {
      p.bubbleTimer = 0.35 + Math.random() * 0.45;
      const swimming = p.moveAmount > 0.2;
      const wakeDirection = Math.abs(p.vx) > 12 ? -Math.sign(p.vx) : -1;
      particles.push({
        x: swimming ? p.x + wakeDirection * 16 + Math.random() * 4 : p.x + 6 + Math.random() * 4,
        y: swimming ? p.y + 10 : p.y - 26,
        vx: swimming ? wakeDirection * 18 + Math.random() * 8 : -8 + Math.random() * 14,
        vy: swimming ? -4 + Math.random() * 8 : -32 - Math.random() * 18,
        life: 0.75 + Math.random() * 0.4,
        maxLife: 1.15,
        r: 2 + Math.random() * 2.5,
        color: "rgba(170, 245, 245, 0.75)",
      });
    }

    // Detect which corridor the rotating spotlight is currently pointing into
    const spotOriginX = p.x + 12 + Math.cos(p.aimAngle) * 38;
    const spotOriginY = p.y - 4 + Math.sin(p.aimAngle) * 38;
    const spotAngle = p.aimAngle + p.wheelAngle * 0.35;
    const probeX = spotOriginX + Math.cos(spotAngle) * 260;
    const probeY = spotOriginY + Math.sin(spotAngle) * 260;
    detectedCorridor = null;
    if (probeX > 140 && probeX < W - 100) {
      for (const c of corridors) {
        if (probeY >= c.y && probeY <= c.y + c.h) {
          detectedCorridor = c;
          if (state.level === 2 && state.mode === "playing") {
            if (c.id === 0 && !dualScan.upper) {
              dualScan.upper = true;
              sfxScan();
              ripples.push({ x: probeX, y: probeY, r: 8, maxR: 52, alpha: 0.8, color: "#52ffd8" });
            } else if (c.id === 2 && !dualScan.lower) {
              dualScan.lower = true;
              sfxScan();
              ripples.push({ x: probeX, y: probeY, r: 8, maxR: 52, alpha: 0.8, color: "#52ffd8" });
            }
          }
          break;
        }
      }
    }

    // Update patrolling sentries inside turbine pits & split corridors
    let anySentryAlert = false;
    for (const s of sentries) {
      if ((s.minLevel || 1) > state.level) continue;
      s.x += s.speed * s.dir * dt;
      if (s.x >= s.maxX) {
        s.x = s.maxX;
        s.dir = -1;
      } else if (s.x <= s.minX) {
        s.x = s.minX;
        s.dir = 1;
      }
      s.y = s.baseY + Math.sin(state.time * 2.2 + s.bobPhase) * 8;

      if (s.alertCooldown > 0) s.alertCooldown -= dt;

      // Direct physical collision between player and sentry
      const colDist = Math.hypot(p.x - s.x, p.y - s.y);
      if (colDist < 34 && state.mode === "playing" && p.hitCooldown <= 0) {
        state.hull = Math.max(0, state.hull - 15);
        state.combo = 0;
        state.flash = 0.7;
        state.shake = Math.max(state.shake, 10);
        p.hitCooldown = 0.85;
        sfxCollision();
        const pushX = (p.x - s.x) / (colDist || 1);
        const pushY = (p.y - s.y) / (colDist || 1);
        p.vx += pushX * 260;
        p.vy += pushY * 220;
        spawnExplosion((p.x + s.x) / 2, (p.y + s.y) / 2, "#ff6844", 16);
      }

      // Check if player is inside sentry vision cone
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      const dist = Math.hypot(dx, dy);
      const facingAngle = s.dir > 0 ? 0 : Math.PI;
      const angleToPlayer = Math.atan2(dy, dx);
      let diff = angleToPlayer - facingAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      s.alert = dist <= s.visionRange && Math.abs(diff) <= s.halfAngle;
      if (s.alert) {
        anySentryAlert = true;
        if (s.alertCooldown <= 0 && state.mode === "playing") {
          state.hull = Math.max(0, state.hull - 8);
          state.flash = 0.45;
          state.shake = Math.max(state.shake, 5);
          s.alertCooldown = 0.9;
        }
      }
    }
    if (p.hitCooldown > 0) p.hitCooldown -= dt;

    if (state.mode === "playing") {
      // Collision detection between player and moving entities (subs, mines, data pods)
      for (let i = entities.length - 1; i >= 0; i--) {
        const e = entities[i];
        const hitR = e.kind === "sub" ? 36 : e.r + 18;
        if (Math.hypot(p.x - e.x, p.y - e.y) <= hitR) {
          entities.splice(i, 1);
          if (e.kind === "pod") {
            state.score += e.points;
            state.hull = Math.min(100, state.hull + 10);
            spawnExplosion(e.x, e.y, "#3be8d0", 16);
          } else if (p.hitCooldown <= 0) {
            const dmg = e.kind === "mine" ? 18 : 12;
            state.hull = Math.max(0, state.hull - dmg);
            state.combo = 0;
            state.flash = 0.75;
            state.shake = Math.max(state.shake, 11);
            p.hitCooldown = 0.75;
            spawnExplosion(e.x, e.y, e.kind === "mine" ? "#f5c542" : "#ff6844", 22);
          }
        }
      }
      statusText.textContent = anySentryAlert
        ? "WARNING // SENTRY DETECTION ACTIVE"
        : p.hitCooldown > 0
          ? "ALERT // HULL IMPACT DETECTED"
          : "ACTIVE SCAN // WEAPONS HOT";
    }

    if (state.shake > 0) state.shake = Math.max(0, state.shake - 22 * dt);
    if (state.flash > 0) state.flash = Math.max(0, state.flash - 2.6 * dt);

    // Update particles & ripples
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.r += (r.maxR - r.r) * (1 - Math.exp(-7 * dt));
      r.alpha -= 1.2 * dt;
      if (r.alpha <= 0) ripples.splice(i, 1);
    }

    if (state.mode !== "playing") return;

    // Cooldowns & ammo reload
    if (state.fireCooldown > 0) state.fireCooldown -= dt;
    if (state.ammo < state.maxAmmo) {
      state.reloadTimer += dt;
      if (state.reloadTimer >= 1.25) {
        state.reloadTimer = 0;
        state.ammo += 1;
      }
    }

    // Spawning
    state.spawnTimer -= dt;
    const interval = Math.max(0.55, 1.65 - (state.wave - 1) * 0.12);
    if (state.spawnTimer <= 0) {
      spawnEntity();
      state.spawnTimer = interval;
    }

    // Update entities
    for (let i = entities.length - 1; i >= 0; i--) {
      const e = entities[i];
      e.bob += dt * 2.4;
      e.x += e.vx * dt;
      e.y += Math.sin(e.bob) * (e.kind === "mine" ? 18 : 8) * dt;

      if (e.x < -110 || e.x > W + 110) {
        if (e.kind === "sub") {
          state.hull = Math.max(0, state.hull - 12);
          state.combo = 0;
          state.flash = 0.5;
          state.shake = Math.max(state.shake, 7);
        }
        entities.splice(i, 1);
      }
    }

    // Update torpedoes & check hits
    for (let i = torpedoes.length - 1; i >= 0; i--) {
      const t = torpedoes[i];
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.life -= dt;

      // Bubble wake
      if (Math.random() < 0.7) {
        particles.push({
          x: t.x,
          y: t.y,
          vx: (Math.random() - 0.5) * 18,
          vy: (Math.random() - 0.5) * 18,
          life: 0.25,
          maxLife: 0.25,
          r: 2.2,
          color: "rgba(170, 245, 240, 0.7)",
        });
      }

      let hit = false;
      for (let j = entities.length - 1; j >= 0; j--) {
        const e = entities[j];
        const hitR = e.kind === "sub" ? 34 : e.r + 12;
        if (Math.hypot(t.x - e.x, t.y - e.y) <= hitR) {
          hit = true;
          entities.splice(j, 1);
          state.combo += 1;
          state.kills += 1;
          const bonus = e.points + Math.min(state.combo - 1, 5) * 25;
          state.score += bonus;
          if (state.score > state.highScore) {
            state.highScore = state.score;
            localStorage.setItem("dynamicPeriscopeHigh", String(state.highScore));
          }
          if (e.kind === "pod") {
            state.hull = Math.min(100, state.hull + 10);
          }
          const color =
            e.kind === "pod" ? "#3be8d0" : e.kind === "mine" ? "#f5c542" : "#ff7b3b";
          spawnExplosion(e.x, e.y, color, 24);
          state.shake = Math.max(state.shake, 9);
          const nextWave = 1 + Math.floor(state.kills / 8);
          if (nextWave !== state.wave) {
            state.wave = nextWave;
            safeCorridorIndex = (safeCorridorIndex + 1 + Math.floor(Math.random() * 2)) % corridors.length;
          }
          break;
        }
      }

      if (hit || t.life <= 0 || t.y < -20 || t.x < -20 || t.x > W + 20) {
        if (!hit && t.life <= 0) {
          spawnExplosion(t.x, t.y, "#55b8c2", 10);
        }
        torpedoes.splice(i, 1);
      }
    }

      if (state.hull <= 0) {
      state.mode = "gameover";
      sfxFailure();
      statusText.textContent = "HULL BREACH // PRESS R TO REDEPLOY";
    }

    // Objective: Reach the exit point (Level 2 requires scanning both split lanes first)
    if (state.mode === "playing") {
      const exitUnlocked = state.level < 2 || (dualScan.upper && dualScan.lower);
      const safe = corridors[safeCorridorIndex];
      const exitX = W - 122;
      const exitY = safe.y + safe.h / 2;
      if (exitUnlocked && Math.hypot(p.x - exitX, p.y - exitY) <= 46) {
        state.mode = state.level === 1 ? "levelcomplete" : "win";
        sfxLevelComplete();
        state.score += 500 + state.hull * 5;
        if (state.score > state.highScore) {
          state.highScore = state.score;
          localStorage.setItem("dynamicPeriscopeHigh", String(state.highScore));
        }
        spawnExplosion(exitX, exitY, "#52ffd8", 30);
        statusText.textContent =
          state.level === 1
            ? "LEVEL 1 COMPLETE // ENTERING LEVEL 2"
            : "LEVEL 2 COMPLETE // MISSION ACCOMPLISHED";
      }
    }
  }

  function drawPolygon(points, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i][0], points[i][1]);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function drawTurbine(t, bright) {
    ctx.save();
    ctx.translate(t.x, t.y);

    // Outer recessed intake chamber
    const chamber = ctx.createRadialGradient(0, 0, t.r * 0.2, 0, 0, t.r + 16);
    chamber.addColorStop(0, bright ? "#0b3b44" : "#04161b");
    chamber.addColorStop(0.75, bright ? "#052028" : "#020d11");
    chamber.addColorStop(1, bright ? "#0d2b33" : "#041216");
    ctx.fillStyle = chamber;
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 14, 0, Math.PI * 2);
    ctx.fill();

    // Glowing coolant ring inside housing
    ctx.strokeStyle = bright ? "rgba(59, 232, 208, 0.42)" : "rgba(59, 232, 208, 0.14)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 2, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating turbine blades
    ctx.save();
    ctx.rotate(state.time * t.speed * t.dir);
    for (let i = 0; i < t.blades; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / t.blades);
      ctx.fillStyle = bright ? "#17464f" : "#0a2026";
      ctx.strokeStyle = bright ? "rgba(112, 224, 218, 0.32)" : "rgba(70, 160, 168, 0.08)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(10, -7);
      ctx.quadraticCurveTo(t.r * 0.55, -20, t.r - 6, -5);
      ctx.lineTo(t.r - 8, 9);
      ctx.quadraticCurveTo(t.r * 0.48, 12, 10, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Outer steel housing ring
    ctx.strokeStyle = bright ? "#1e4b56" : "#0b1f25";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 9, 0, Math.PI * 2);
    ctx.stroke();

    // Housing bolts
    ctx.fillStyle = bright ? "#3b7582" : "#142f36";
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * (t.r + 9), Math.sin(a) * (t.r + 9), 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center glowing turbine hub
    const pulse = 0.72 + 0.28 * Math.sin(state.time * 3.2 + t.x * 0.01);
    ctx.fillStyle = bright ? "#0f2e36" : "#06161b";
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bright
      ? `rgba(82, 255, 216, ${0.55 * pulse})`
      : `rgba(59, 232, 208, ${0.22 * pulse})`;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();

    // Support cross-struts
    ctx.strokeStyle = bright ? "rgba(25, 68, 76, 0.85)" : "rgba(10, 30, 36, 0.7)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-t.r - 12, 0);
    ctx.lineTo(-18, 0);
    ctx.moveTo(18, 0);
    ctx.lineTo(t.r + 12, 0);
    ctx.stroke();

    ctx.restore();
  }

  function drawSentries(bright) {
    for (const s of sentries) {
      if ((s.minLevel || 1) > state.level) continue;
      const facing = s.dir > 0 ? 0 : Math.PI;
      ctx.save();
      ctx.translate(s.x, s.y);

      // Forward vision cone
      const coneColor = s.alert
        ? "rgba(255, 86, 56, 0.28)"
        : bright
          ? "rgba(245, 197, 66, 0.18)"
          : "rgba(245, 197, 66, 0.08)";
      ctx.fillStyle = coneColor;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, s.visionRange, facing - s.halfAngle, facing + s.halfAngle);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = s.alert
        ? "rgba(255, 96, 64, 0.8)"
        : bright
          ? "rgba(245, 197, 66, 0.35)"
          : "rgba(245, 197, 66, 0.14)";
      ctx.lineWidth = s.alert ? 1.8 : 1;
      ctx.stroke();

      // Sentry drone chassis
      ctx.save();
      ctx.scale(s.dir, 1);

      // Rear thruster glow
      const thrust = 0.65 + 0.35 * Math.sin(state.time * 16 + s.bobPhase);
      ctx.fillStyle = s.alert ? "#ff5e3a" : `rgba(82, 255, 216, ${thrust})`;
      ctx.beginPath();
      ctx.moveTo(-14, -4);
      ctx.lineTo(-22 - thrust * 4, 0);
      ctx.lineTo(-14, 4);
      ctx.closePath();
      ctx.fill();

      // Body shell
      ctx.fillStyle = bright ? "#24434d" : "#0e1f26";
      ctx.strokeStyle = s.alert ? "#ff6844" : "#f5c542";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-14, -9, 28, 18, 7);
      ctx.fill();
      ctx.stroke();

      // Glowing sensor eye
      ctx.fillStyle = s.alert ? "#ff4c2e" : "#f5c542";
      ctx.beginPath();
      ctx.arc(9, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      if (s.alert) {
        ctx.fillStyle = "#ff704d";
        ctx.font = "bold 11px Consolas, monospace";
        ctx.textAlign = "center";
        ctx.fillText("! DETECTED !", 0, -18);
      }

      ctx.restore();
    }
  }

  function drawLevel2Obstacles() {
    if (state.level !== 2) return;
    for (const ob of level2Obstacles) {
      ctx.save();
      ctx.fillStyle = "#0e2932";
      ctx.strokeStyle = "#3b7582";
      ctx.lineWidth = 2;
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);

      // Industrial hazard stripes on bulkhead ends
      ctx.fillStyle = "rgba(245, 197, 66, 0.45)";
      ctx.fillRect(ob.x + 2, ob.y + 2, 6, ob.h - 4);
      ctx.fillRect(ob.x + ob.w - 8, ob.y + 2, 6, ob.h - 4);

      if (ob.label) {
        ctx.fillStyle = "#7ea3ae";
        ctx.font = "bold 11px Consolas, monospace";
        ctx.textAlign = "center";
        ctx.fillText(ob.label, ob.x + ob.w / 2, ob.y + ob.h / 2 + 4);
      }
      ctx.restore();
    }
  }

  function drawBackground(bright) {
    // Deep blue-green hydroelectric ocean gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    if (bright) {
      bg.addColorStop(0, "#0a363f");
      bg.addColorStop(0.5, "#06222b");
      bg.addColorStop(1, "#031218");
    } else {
      bg.addColorStop(0, "#04181e");
      bg.addColorStop(0.55, "#020f14");
      bg.addColorStop(1, "#01070a");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle water caustics ripple near top surface
    ctx.strokeStyle = bright ? "rgba(92, 235, 220, 0.12)" : "rgba(70, 200, 195, 0.04)";
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      const baseY = 26 + row * 24;
      for (let x = 0; x <= W; x += 28) {
        const wy = baseY + Math.sin(x * 0.018 + state.time * 1.4 + row * 1.9) * 6;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }

    // Slow, low-contrast current lines keep the water moving without adding many draw calls.
    ctx.strokeStyle = bright ? "rgba(110, 220, 220, 0.055)" : "rgba(70, 160, 170, 0.02)";
    ctx.lineWidth = 1;
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      const baseY = 190 + row * 120;
      for (let x = 110; x <= 890; x += 48) {
        const waveY =
          baseY +
          Math.sin(x * 0.014 - state.time * 0.55 + row * 1.7) * 3 +
          Math.sin(x * 0.027 + state.time * 0.3 + row) * 1.4;
        if (x === 110) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }

    // Volumetric light shafts from above
    for (let i = 0; i < 4; i++) {
      const sx = 140 + i * 225 + Math.sin(state.time * 0.28 + i) * 26;
      const shaft = ctx.createLinearGradient(sx, 0, sx + 90, H * 0.88);
      const a = bright ? 0.085 : 0.03;
      shaft.addColorStop(0, `rgba(76, 230, 212, ${a})`);
      shaft.addColorStop(1, "rgba(76, 230, 212, 0)");
      ctx.fillStyle = shaft;
      ctx.beginPath();
      ctx.moveTo(sx - 28, 0);
      ctx.lineTo(sx + 62, 0);
      ctx.lineTo(sx + 185, H * 0.88);
      ctx.lineTo(sx - 10, H * 0.88);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle sonar grid
    ctx.strokeStyle = bright ? "rgba(59, 232, 208, 0.08)" : "rgba(59, 232, 208, 0.025)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Hydroelectric turbine bays
    for (const t of turbines) {
      drawTurbine(t, bright);
    }

    // Distant turbine hall silhouettes along the trench floor
    ctx.fillStyle = bright ? "#061d25" : "#030c10";
    for (const s of silhouettes) {
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.fillRect(s.x + 12, s.y - 16, s.w - 24, 16);
    }

    // Heavy industrial pipes with rivets and glowing flow indicators
    for (const p of pipes) {
      ctx.fillStyle = bright ? "#12313b" : "#07161c";
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = bright ? "rgba(110, 225, 220, 0.16)" : "rgba(110, 225, 220, 0.05)";
      if (p.w > p.h) {
        ctx.fillRect(p.x, p.y, p.w, 3);
      } else {
        ctx.fillRect(p.x, p.y, 3, p.h);
      }

      if (p.flow) {
        ctx.strokeStyle = bright ? "rgba(59, 232, 208, 0.35)" : "rgba(59, 232, 208, 0.1)";
        ctx.lineWidth = 2;
        ctx.setLineDash([16, 22]);
        ctx.lineDashOffset = -state.time * 42;
        ctx.beginPath();
        if (p.w > p.h) {
          ctx.moveTo(p.x, p.y + p.h / 2);
          ctx.lineTo(p.x + p.w, p.y + p.h / 2);
        } else {
          ctx.moveTo(p.x + p.w / 2, p.y);
          ctx.lineTo(p.x + p.w / 2, p.y + p.h);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (p.rivets) {
        ctx.fillStyle = bright ? "#245460" : "#0e232a";
        if (p.w > p.h) {
          for (let rx = 20; rx < W; rx += 64) {
            ctx.beginPath();
            ctx.arc(rx, p.y + p.h / 2, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          for (let ry = 20; ry < H; ry += 64) {
            ctx.beginPath();
            ctx.arc(p.x + p.w / 2, ry, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Layered rocky canyon walls framing the left and right edges
    drawPolygon(
      leftWall,
      bright ? "#0a2026" : "#040f13",
      bright ? "rgba(62, 165, 168, 0.2)" : "rgba(35, 95, 100, 0.08)"
    );
    drawPolygon(leftWallInner, bright ? "#06151a" : "#02090c");
    drawPolygon(
      rightWall,
      bright ? "#0a2026" : "#040f13",
      bright ? "rgba(62, 165, 168, 0.2)" : "rgba(35, 95, 100, 0.08)"
    );
    drawPolygon(rightWallInner, bright ? "#06151a" : "#02090c");

    // Glowing industrial warning beacons
    for (const bc of beacons) {
      const pulse = 0.45 + 0.55 * Math.sin(state.time * 2.8 + bc.phase);
      ctx.save();
      ctx.globalAlpha = bright ? pulse : pulse * 0.45;
      ctx.fillStyle = bc.color;
      ctx.shadowColor = bc.color;
      ctx.shadowBlur = bright ? 14 : 6;
      ctx.beginPath();
      ctx.arc(bc.x, bc.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Ambient sediment & bubbles
    for (const s of sediment) {
      ctx.fillStyle = `rgba(140, 220, 220, ${bright ? s.a * 1.4 : s.a * 0.6})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const b of bubbles) {
      const pulse = 0.32 + Math.sin(state.time * 2 + b.drift) * 0.04;
      const radius = b.r * (0.96 + Math.sin(state.time * 1.6 + b.drift) * 0.04);
      ctx.strokeStyle = bright
        ? `rgba(155, 245, 240, ${pulse})`
        : `rgba(115, 205, 205, ${pulse * 0.38})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      if (b.r > 2.5) {
        ctx.strokeStyle = bright ? "rgba(220, 255, 255, 0.38)" : "rgba(175, 225, 225, 0.12)";
        ctx.beginPath();
        ctx.arc(b.x - radius * 0.18, b.y - radius * 0.18, radius * 0.58, Math.PI * 1.1, Math.PI * 1.65);
        ctx.stroke();
      }
    }
  }

  function drawEntities(bright) {
    for (const e of entities) {
      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.kind === "sub") {
        ctx.scale(e.dir, 1);
        // Hull
        ctx.fillStyle = bright ? "#3b5b66" : "#12242c";
        ctx.beginPath();
        ctx.ellipse(0, 0, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = bright ? "#ff7b3b" : "rgba(255,123,59,0.22)";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Conning tower
        ctx.fillStyle = bright ? "#29424b" : "#0e1d24";
        ctx.fillRect(-10, -20, 22, 12);
        // Glowing porthole
        ctx.fillStyle = bright ? "#ff8c4a" : "rgba(255,140,74,0.25)";
        ctx.beginPath();
        ctx.arc(16, -2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        // Propeller blades
        ctx.fillStyle = bright ? "#8cc4cc" : "#1b343d";
        const spin = Math.sin(state.time * 24) * 8;
        ctx.fillRect(-e.w / 2 - 5, -spin / 2 - 2, 5, spin + 4);
      } else if (e.kind === "mine") {
        ctx.fillStyle = bright ? "#2c383e" : "#10181d";
        ctx.beginPath();
        ctx.arc(0, 0, e.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = bright ? "#f5c542" : "rgba(245,197,66,0.2)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Spikes
        for (let a = 0; a < 8; a++) {
          const ang = (a * Math.PI) / 4 + state.time * 0.4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * e.r, Math.sin(ang) * e.r);
          ctx.lineTo(Math.cos(ang) * (e.r + 7), Math.sin(ang) * (e.r + 7));
          ctx.stroke();
        }
        // Center warning light
        ctx.fillStyle = Math.sin(state.time * 6 + e.bob) > 0 ? "#ff5b3b" : "#5e241b";
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Bonus data pod
        ctx.rotate(Math.sin(state.time * 2 + e.bob) * 0.2);
        ctx.fillStyle = bright ? "#14484d" : "#0a2024";
        ctx.strokeStyle = bright ? "#3be8d0" : "rgba(59,232,208,0.28)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -e.r);
        ctx.lineTo(e.r, 0);
        ctx.lineTo(0, e.r);
        ctx.lineTo(-e.r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = bright ? "#3be8d0" : "rgba(59,232,208,0.22)";
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawTorpedoesAndEffects() {
    for (const r of ripples) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.alpha);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const t of torpedoes) {
      const ang = Math.atan2(t.vy, t.vx);
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(ang);
      ctx.fillStyle = "#e8fffa";
      ctx.shadowColor = "#3be8d0";
      ctx.shadowBlur = 10;
      ctx.fillRect(-10, -2.5, 18, 5);
      ctx.fillStyle = "#3be8d0";
      ctx.fillRect(6, -1.5, 6, 3);
      ctx.restore();
    }

    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPeriscopeLens() {
    const { x, y, radius, zoom } = state.periscope;
    const p = state.player;
    const spotOriginX = p.x + 12 + Math.cos(p.aimAngle) * 38;
    const spotOriginY = p.y - 4 + Math.sin(p.aimAngle) * 38;
    const spotAngle = p.aimAngle + p.wheelAngle * 0.35;
    const spotLen = 460;
    const halfSpread = 0.24; // ~27° total beam width
    const spotX1 = spotOriginX + Math.cos(spotAngle - halfSpread) * spotLen;
    const spotY1 = spotOriginY + Math.sin(spotAngle - halfSpread) * spotLen;
    const spotX2 = spotOriginX + Math.cos(spotAngle + halfSpread) * spotLen;
    const spotY2 = spotOriginY + Math.sin(spotAngle + halfSpread) * spotLen;

    // Outer dark vignette mask outside BOTH the periscope lens and spotlight cone
    ctx.save();
    ctx.fillStyle = "rgba(1, 6, 10, 0.8)";
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(x, y, radius, 0, Math.PI * 2, true);
    ctx.moveTo(spotOriginX, spotOriginY);
    ctx.lineTo(spotX2, spotY2);
    ctx.arc(spotOriginX, spotOriginY, spotLen, spotAngle + halfSpread, spotAngle - halfSpread, true);
    ctx.closePath();
    ctx.fill("evenodd");
    ctx.restore();

    // Inner bright clipped world inside the spotlight cone & periscope lens
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(spotOriginX, spotOriginY);
    ctx.lineTo(spotX1, spotY1);
    ctx.arc(spotOriginX, spotOriginY, spotLen, spotAngle - halfSpread, spotAngle + halfSpread, false);
    ctx.closePath();
    ctx.moveTo(x + radius, y);
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();

    drawBackground(true);
    drawLevel2Obstacles();
    drawCorridors();
    drawSentries(true);
    drawEntities(true);
    drawTorpedoesAndEffects();

    // Volumetric spotlight beam tint inside cone
    const coneGrad = ctx.createRadialGradient(
      spotOriginX,
      spotOriginY,
      10,
      spotOriginX,
      spotOriginY,
      spotLen
    );
    coneGrad.addColorStop(0, "rgba(180, 255, 245, 0.24)");
    coneGrad.addColorStop(0.35, "rgba(82, 255, 216, 0.12)");
    coneGrad.addColorStop(1, "rgba(59, 232, 208, 0)");
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(spotOriginX, spotOriginY);
    ctx.lineTo(spotX1, spotY1);
    ctx.arc(spotOriginX, spotOriginY, spotLen, spotAngle - halfSpread, spotAngle + halfSpread, false);
    ctx.closePath();
    ctx.fill();

    // Subtle glass tint inside periscope lens
    const tint = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius);
    tint.addColorStop(0, "rgba(59, 232, 208, 0.04)");
    tint.addColorStop(0.85, "rgba(59, 232, 208, 0.09)");
    tint.addColorStop(1, "rgba(2, 12, 16, 0.55)");
    ctx.fillStyle = tint;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    // Crosshair lines & ticks
    ctx.strokeStyle = "rgba(104, 245, 224, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - radius, y);
    ctx.lineTo(x - 16, y);
    ctx.moveTo(x + 16, y);
    ctx.lineTo(x + radius, y);
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x, y - 16);
    ctx.moveTo(x, y + 16);
    ctx.lineTo(x, y + radius);
    ctx.stroke();

    // Range ticks
    for (let d = 30; d < radius - 14; d += 26) {
      ctx.beginPath();
      ctx.moveTo(x + d, y - 4);
      ctx.lineTo(x + d, y + 4);
      ctx.moveTo(x - d, y - 4);
      ctx.lineTo(x - d, y + 4);
      ctx.moveTo(x - 4, y + d);
      ctx.lineTo(x + 4, y + d);
      ctx.moveTo(x - 4, y - d);
      ctx.lineTo(x + 4, y - d);
      ctx.stroke();
    }

    // Center reticle dot
    ctx.strokeStyle = "#3be8d0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();

    // Lens metallic bezel ring
    ctx.save();
    ctx.strokeStyle = "#3be8d0";
    ctx.lineWidth = 2.5;
    ctx.shadowColor = "rgba(59, 232, 208, 0.55)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x, y, radius + 4, 0, Math.PI * 2);
    ctx.stroke();

    // Readouts around bezel
    ctx.fillStyle = "#8cf5e5";
    ctx.font = "11px Consolas, monospace";
    const bearing = Math.round((x / W) * 360)
      .toString()
      .padStart(3, "0");
    const depth = Math.round(120 + (y / H) * 340);
    ctx.fillText(`BRG ${bearing}°`, x - radius + 6, Math.max(18, y - radius - 8));
    ctx.fillText(`${depth}M`, x + radius - 34, Math.max(18, y - radius - 8));
    ctx.fillText(`ZM ${zoom.toFixed(1)}X`, x - 24, Math.min(H - 10, y + radius + 18));
    ctx.restore();
  }

  function drawCorridors() {
    for (const c of corridors) {
      const isSafe = c.id === safeCorridorIndex;
      const isIlluminated = detectedCorridor && detectedCorridor.id === c.id;
      const x0 = 152;
      const w = W - 294;
      const midY = c.y + c.h / 2;

      ctx.save();
      if (isSafe) {
        const alpha = isIlluminated ? 0.2 : 0.06;
        ctx.fillStyle = `rgba(59, 232, 208, ${alpha})`;
        ctx.fillRect(x0, c.y, w, c.h);

        ctx.strokeStyle = isIlluminated ? "rgba(82, 255, 216, 0.85)" : "rgba(59, 232, 208, 0.25)";
        ctx.lineWidth = isIlluminated ? 2.5 : 1;
        ctx.setLineDash([12, 10]);
        ctx.lineDashOffset = -state.time * 40;
        ctx.strokeRect(x0, c.y, w, c.h);
        ctx.setLineDash([]);

        // Animated safe directional chevrons
        ctx.strokeStyle = isIlluminated ? "rgba(82, 255, 216, 0.78)" : "rgba(59, 232, 208, 0.2)";
        ctx.lineWidth = 2;
        const offset = (state.time * 55) % 80;
        for (let cx = x0 + 40 + offset; cx < x0 + w - 30; cx += 80) {
          ctx.beginPath();
          ctx.moveTo(cx - 10, midY - 12);
          ctx.lineTo(cx + 4, midY);
          ctx.lineTo(cx - 10, midY + 12);
          ctx.stroke();
        }

        if (isIlluminated) {
          ctx.fillStyle = "#52ffd8";
          ctx.font = "bold 12px Consolas, monospace";
          ctx.fillText(`SAFE CORRIDOR // ${c.label}`, x0 + 14, c.y + 20);
        }
      } else {
        const alpha = isIlluminated ? 0.16 : 0.03;
        ctx.fillStyle = `rgba(255, 92, 64, ${alpha})`;
        ctx.fillRect(x0, c.y, w, c.h);

        ctx.strokeStyle = isIlluminated ? "rgba(255, 108, 74, 0.8)" : "rgba(255, 92, 64, 0.18)";
        ctx.lineWidth = isIlluminated ? 2 : 1;
        ctx.strokeRect(x0, c.y, w, c.h);

        if (isIlluminated) {
          // Hazard diagonal warning ticks along edges
          ctx.strokeStyle = "rgba(255, 120, 74, 0.45)";
          ctx.lineWidth = 2;
          for (let hx = x0 + 16; hx < x0 + w - 16; hx += 36) {
            ctx.beginPath();
            ctx.moveTo(hx, c.y);
            ctx.lineTo(hx - 10, c.y + 12);
            ctx.moveTo(hx, c.y + c.h);
            ctx.lineTo(hx - 10, c.y + c.h - 12);
            ctx.stroke();
          }
          ctx.fillStyle = "#ff7b54";
          ctx.font = "bold 12px Consolas, monospace";
          ctx.fillText(`UNSAFE // ${c.label} HAZARD`, x0 + 14, c.y + 20);
        }
      }
      ctx.restore();
    }

    // Exit point at the end of the safe corridor
    const safe = corridors[safeCorridorIndex];
    const ex = W - 122;
    const ey = safe.y + safe.h / 2;
    const pulse = 0.72 + 0.28 * Math.sin(state.time * 4.2);

    ctx.save();
    ctx.translate(ex, ey);
    const glow = ctx.createRadialGradient(0, 0, 6, 0, 0, 42);
    glow.addColorStop(0, `rgba(82, 255, 216, ${0.42 * pulse})`);
    glow.addColorStop(1, "rgba(82, 255, 216, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.fill();

    // Rotating outer hatch ring
    ctx.save();
    ctx.rotate(state.time * 1.1);
    ctx.strokeStyle = "#52ffd8";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Inner portal core (locked amber on Level 2 until both split lanes are scanned)
    const exitUnlocked = state.level < 2 || (dualScan.upper && dualScan.lower);
    ctx.fillStyle = exitUnlocked ? "rgba(18, 92, 88, 0.85)" : "rgba(78, 52, 18, 0.85)";
    ctx.strokeStyle = exitUnlocked ? "#b8fff0" : "#f5c542";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = exitUnlocked ? "#e8fff9" : "#ffd97d";
    ctx.font = "bold 10px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(exitUnlocked ? "EXIT" : "LOCK", 0, 4);
    ctx.restore();
  }

  function drawHUD() {
    ctx.save();

    // Top-left panel: Score & Level badge
    ctx.fillStyle = "rgba(4, 18, 24, 0.78)";
    ctx.strokeStyle = "rgba(59, 232, 208, 0.3)";
    ctx.lineWidth = 1;
    ctx.fillRect(14, 10, 178, 48);
    ctx.strokeRect(14, 10, 178, 48);

    ctx.textAlign = "left";
    ctx.font = "bold 13px Consolas, monospace";
    ctx.fillStyle = "#c8f2ec";
    ctx.fillText(`SCORE  ${String(state.score).padStart(5, "0")}`, 24, 30);
    ctx.fillStyle = "#52ffd8";
    ctx.font = "bold 12px Consolas, monospace";
    ctx.fillText(`LVL ${state.level}  //  WAVE ${state.wave}`, 24, 49);

    // Top-right panel: High score, Combo & Mute indicator
    ctx.fillStyle = "rgba(4, 18, 24, 0.78)";
    ctx.fillRect(W - 192, 10, 178, 48);
    ctx.strokeRect(W - 192, 10, 178, 48);

    ctx.textAlign = "right";
    ctx.font = "bold 13px Consolas, monospace";
    ctx.fillStyle = "#c8f2ec";
    ctx.fillText(`HIGH  ${String(state.highScore).padStart(5, "0")}`, W - 24, 30);
    ctx.fillStyle = state.combo > 1 ? "#f5c542" : "#7ea3ae";
    ctx.font = "11px Consolas, monospace";
    ctx.fillText(
      `COMBO x${Math.max(1, state.combo)}  |  ${soundMuted ? "MUTE" : "SFX"}`,
      W - 24,
      49
    );

    // Top-center panel: health, visibility and objective progress
    const panelW = 248;
    const panelH = state.level === 2 ? 82 : 66;
    const sentryAlert = sentries.some(
      (s) => (s.minLevel || 1) <= state.level && s.alert
    );
    const criticalHull = state.hull <= 30;
    const highTorque = state.player.torque >= 78;
    const warning = sentryAlert || criticalHull || highTorque;
    const warningPulse = 0.62 + 0.38 * Math.sin(state.time * 7);
    ctx.fillStyle = "rgba(4, 18, 24, 0.8)";
    ctx.fillRect(W / 2 - panelW / 2, 10, panelW, panelH);
    ctx.strokeStyle = warning
      ? `rgba(255, 94, 58, ${0.35 + warningPulse * 0.55})`
      : "rgba(59, 232, 208, 0.3)";
    ctx.strokeRect(W / 2 - panelW / 2, 10, panelW, panelH);

    ctx.textAlign = "center";
    const barW = 200;
    const barH = 10;
    const bx = W / 2 - barW / 2;
    const by = 18;
    const hullValue = Math.max(0, Math.min(100, hudMeters.hull));
    ctx.fillStyle = "rgba(8, 22, 28, 0.9)";
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    const hullColor = hullValue > 55 ? "#3be8d0" : hullValue > 30 ? "#f5c542" : "#ff5e3a";
    ctx.fillStyle = hullColor;
    ctx.fillRect(bx, by, (barW * hullValue) / 100, barH);
    // Segmented ticks
    ctx.strokeStyle = "rgba(4, 18, 24, 0.7)";
    for (let i = 1; i < 5; i++) {
      const txTick = bx + (barW * i) / 5;
      ctx.beginPath();
      ctx.moveTo(txTick, by);
      ctx.lineTo(txTick, by + barH);
      ctx.stroke();
    }

    ctx.fillStyle = hullColor;
    ctx.font = "bold 11px Consolas, monospace";
    ctx.fillText(`HULL ${Math.round(hullValue)}%`, W / 2, by + 23);

    // Visibility / route indicator
    if (detectedCorridor) {
      const safe = detectedCorridor.id === safeCorridorIndex;
      ctx.fillStyle = safe ? "#52ffd8" : "#ff7b54";
      ctx.fillText(
        `VISIBILITY: ${detectedCorridor.label} / ${safe ? "SAFE" : "HAZARD"}`,
        W / 2,
        by + 37
      );
    } else {
      ctx.fillStyle = "#6b8e99";
      ctx.fillText("VISIBILITY: SEARCHING...", W / 2, by + 37);
    }

    ctx.font = "bold 10px Consolas, monospace";
    if (criticalHull || sentryAlert || highTorque) {
      ctx.fillStyle = `rgba(255, 105, 75, ${0.65 + warningPulse * 0.35})`;
      const alertText = criticalHull
        ? "WARNING: HULL CRITICAL"
        : sentryAlert
          ? "WARNING: SENTRY DETECTED"
          : "WARNING: TORQUE HIGH";
      ctx.fillText(alertText, W / 2, by + 51);
    } else {
      ctx.fillStyle = "#8baeb5";
      const processText =
        state.level === 2
          ? dualScan.upper && dualScan.lower
            ? "PROCESS: EXIT UNLOCKED"
            : "PROCESS: SCAN BOTH LANES"
          : detectedCorridor && detectedCorridor.id === safeCorridorIndex
            ? "PROCESS: ROUTE CONFIRMED"
            : "PROCESS: SEARCH SAFE ROUTE";
      ctx.fillText(processText, W / 2, by + 51);
    }

    if (state.level === 2) {
      const u = dualScan.upper ? "✓" : " ";
      const l = dualScan.lower ? "✓" : " ";
      ctx.fillStyle = dualScan.upper && dualScan.lower ? "#52ffd8" : "#f5c542";
      ctx.fillText(`LANES [${u}] UPPER   [${l}] LOWER`, W / 2, by + 66);
    }

    // Bottom-center torpedo ammo pips
    const pipW = 20;
    const gap = 8;
    const totalW = state.maxAmmo * pipW + (state.maxAmmo - 1) * gap;
    const px0 = W / 2 - totalW / 2;
    ctx.fillStyle = "rgba(4, 18, 24, 0.78)";
    ctx.fillRect(px0 - 10, H - 30, totalW + 20, 20);
    ctx.strokeRect(px0 - 10, H - 30, totalW + 20, 20);
    for (let i = 0; i < state.maxAmmo; i++) {
      ctx.fillStyle = i < state.ammo ? "#3be8d0" : "rgba(59, 232, 208, 0.16)";
      ctx.fillRect(px0 + i * (pipW + gap), H - 24, pipW, 8);
    }

    // Bottom-left polished torque meter panel
    const tVal = Math.max(0, Math.min(100, Math.round(hudMeters.torque)));
    const tBarW = 156;
    const tBarH = 9;
    const tx = 22;
    const ty = H - 24;
    const tColor = tVal > 75 ? "#ff5e3a" : tVal > 42 ? "#f5c542" : "#3be8d0";
    ctx.fillStyle = "rgba(4, 18, 24, 0.78)";
    ctx.fillRect(14, H - 46, 174, 38);
    ctx.strokeStyle = highTorque
      ? `rgba(255, 94, 58, ${0.35 + warningPulse * 0.55})`
      : "rgba(59, 232, 208, 0.3)";
    ctx.strokeRect(14, H - 46, 174, 38);
    ctx.textAlign = "left";
    ctx.font = "bold 11px Consolas, monospace";
    ctx.fillStyle = tColor;
    ctx.fillText(
      `TORQUE ${String(tVal).padStart(3, " ")}%${tVal > 75 ? " [!]" : ""}`,
      tx,
      ty - 6
    );
    ctx.fillStyle = "rgba(8, 22, 28, 0.9)";
    ctx.fillRect(tx - 1, ty - 1, tBarW + 2, tBarH + 2);
    ctx.fillStyle = tColor;
    ctx.fillRect(tx, ty, (tBarW * tVal) / 100, tBarH);

    ctx.restore();
  }

  function drawOverlay(title, subtitle, actionLabel) {
    ctx.save();
    ctx.fillStyle = "rgba(2, 10, 14, 0.62)";
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(59, 232, 208, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(W / 2 - 220, H / 2 - 96, 440, 192);

    ctx.textAlign = "center";
    ctx.fillStyle = "#3be8d0";
    ctx.font = "bold 36px Consolas, monospace";
    ctx.fillText(title, W / 2, H / 2 - 30);

    ctx.fillStyle = "#b8dfe5";
    ctx.font = "14px Consolas, monospace";
    ctx.fillText(subtitle, W / 2, H / 2 + 12);

    ctx.fillStyle = "#f5c542";
    ctx.font = "bold 15px Consolas, monospace";
    const blink = 0.65 + 0.35 * Math.sin(state.time * 4.5);
    ctx.globalAlpha = blink;
    ctx.fillText(actionLabel, W / 2, H / 2 + 60);
    ctx.restore();
  }

  function drawPlayer() {
    const p = state.player;
    const kick = Math.sin(p.flipperPhase) * (3 + p.moveAmount * 7);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Subtle soft glow behind explorer for high visibility
    const aura = ctx.createRadialGradient(0, -4, 6, 0, -4, 56);
    aura.addColorStop(0, "rgba(82, 255, 216, 0.2)");
    aura.addColorStop(0.55, "rgba(245, 197, 66, 0.08)");
    aura.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -4, 56, 0, Math.PI * 2);
    ctx.fill();

    // Faint targeting beam from periscope device toward the lens
    ctx.save();
    ctx.translate(12, -4);
    const beamLen = Math.hypot(
      state.periscope.x - (p.x + 12),
      state.periscope.y - (p.y - 4)
    );
    const beamGrad = ctx.createLinearGradient(0, 0, Math.cos(p.aimAngle) * beamLen, Math.sin(p.aimAngle) * beamLen);
    beamGrad.addColorStop(0, `rgba(82, 255, 216, ${0.18 + p.scopeActivity * 0.2})`);
    beamGrad.addColorStop(0.7, "rgba(82, 255, 216, 0.05)");
    beamGrad.addColorStop(1, "rgba(82, 255, 216, 0)");
    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -state.time * 36;
    ctx.beginPath();
    ctx.moveTo(Math.cos(p.aimAngle) * 38, Math.sin(p.aimAngle) * 38);
    ctx.lineTo(Math.cos(p.aimAngle) * Math.max(42, beamLen - state.periscope.radius), Math.sin(p.aimAngle) * Math.max(42, beamLen - state.periscope.radius));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.rotate(p.bodyTilt);

    // Animated flippers & legs
    ctx.strokeStyle = "#1c2f36";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    // Back leg
    ctx.beginPath();
    ctx.moveTo(-4, 18);
    ctx.lineTo(-14 - kick * 0.6, 36);
    ctx.stroke();
    ctx.fillStyle = "#f5c542";
    ctx.beginPath();
    ctx.ellipse(-18 - kick * 0.6, 39, 9, 4, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Front leg
    ctx.strokeStyle = "#d99b26";
    ctx.beginPath();
    ctx.moveTo(2, 18);
    ctx.lineTo(-4 + kick * 0.6, 38);
    ctx.stroke();
    ctx.fillStyle = "#3be8d0";
    ctx.beginPath();
    ctx.ellipse(-2 + kick * 0.6, 41, 10, 4, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Oxygen tank on back
    ctx.fillStyle = "#264852";
    ctx.strokeStyle = "#52ffd8";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-18, -10, 12, 26, 5);
    ctx.fill();
    ctx.stroke();
    // Tank gauge stripe
    ctx.fillStyle = "#f5c542";
    ctx.fillRect(-17, -2, 10, 3);

    // Torso (industrial amber diving suit)
    ctx.fillStyle = "#e8a838";
    ctx.strokeStyle = "#243c44";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-10, -10, 22, 30, 8);
    ctx.fill();
    ctx.stroke();

    // Chest harness & glowing status light
    ctx.fillStyle = "#1c333b";
    ctx.fillRect(-8, 1, 18, 6);
    ctx.fillStyle = "#52ffd8";
    ctx.beginPath();
    ctx.arc(3, 4, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Diving helmet
    ctx.fillStyle = "#f5c542";
    ctx.strokeStyle = "#243c44";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(1, -21, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing cyan visor
    const visor = ctx.createRadialGradient(8, -22, 1, 7, -21, 9);
    visor.addColorStop(0, "#d8fff8");
    visor.addColorStop(0.55, "#3be8d0");
    visor.addColorStop(1, "#0d4a52");
    ctx.fillStyle = visor;
    ctx.beginPath();
    ctx.ellipse(7, -21, 6.5, 7.5, 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Rotating periscope device, flywheel-coil assembly & arm
    ctx.save();
    ctx.translate(12, -4);
    ctx.rotate(p.aimAngle);
    ctx.translate(-p.recoil, 0);

    // Support arm
    ctx.strokeStyle = "#e8a838";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-6, 4);
    ctx.lineTo(14, 2);
    ctx.stroke();

    // Periscope housing tube
    ctx.fillStyle = "#223b44";
    ctx.strokeStyle = "#62d9ce";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(4, -5, 36, 10, 3);
    ctx.fill();
    ctx.stroke();

    // Vertical optic riser
    ctx.fillStyle = "#193038";
    ctx.fillRect(10, -14, 7, 10);
    ctx.fillStyle = "#52ffd8";
    ctx.beginPath();
    ctx.arc(13.5, -14, 2.4, 0, Math.PI * 2);
    ctx.fill();
    if (p.scopeActivity > 0.02) {
      ctx.strokeStyle = `rgba(82, 255, 216, ${p.scopeActivity * 0.75})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(13.5, -14, 4 + (1 - p.scopeActivity) * 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Glowing electromagnetic coil windings around the barrel (brighten with flywheel RPM)
    const rpmFactor = Math.min(1, Math.abs(p.wheelSpeed) / 9.5);
    const coilPulse = 0.65 + 0.35 * Math.sin(state.time * (5.5 + rpmFactor * 10));
    const coilGlow = Math.min(1, 0.35 + 0.45 * coilPulse + rpmFactor * 0.35);
    for (let i = 0; i < 3; i++) {
      const cx = 20 + i * 5;
      // Metallic copper coil ring
      ctx.fillStyle = "#b87a3d";
      ctx.fillRect(cx, -6.5, 3, 13);
      // Glowing cyan energy gap between windings
      ctx.fillStyle = `rgba(82, 255, 216, ${coilGlow})`;
      ctx.fillRect(cx + 3, -5.5, 2, 11);
    }

    // Mechanical flywheel mounted beneath the periscope base
    const fx = 6;
    const fy = 12;
    const fr = 10.5;
    const wheelAngle = p.wheelAngle;

    // Mounting bracket from periscope to flywheel
    ctx.fillStyle = "#2c4954";
    ctx.fillRect(fx - 3, 4, 6, 8);

    // Outer metallic flywheel rim
    ctx.save();
    ctx.translate(fx, fy);
    ctx.fillStyle = "#152830";
    ctx.strokeStyle = "#95b9c4";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, fr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating spokes inside flywheel
    ctx.rotate(wheelAngle);
    ctx.strokeStyle = "#d0e4ea";
    ctx.lineWidth = 1.6;
    for (let s = 0; s < 3; s++) {
      const a = (s * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -fr * 0.85, Math.sin(a) * -fr * 0.85);
      ctx.lineTo(Math.cos(a) * fr * 0.85, Math.sin(a) * fr * 0.85);
      ctx.stroke();
    }

    // Center metallic axle bolt
    ctx.fillStyle = "#f5c542";
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Connecting rod linking flywheel crank pin to barrel piston collar
    const pinX = fx + Math.cos(wheelAngle) * 6.5;
    const pinY = fy + Math.sin(wheelAngle) * 6.5;
    const collarX = 21 + Math.cos(wheelAngle) * 4;
    const collarY = 5.5;

    ctx.strokeStyle = "#c9d9de";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(pinX, pinY);
    ctx.lineTo(collarX, collarY);
    ctx.stroke();

    // Crank pin & piston collar joints
    ctx.fillStyle = "#52ffd8";
    ctx.beginPath();
    ctx.arc(pinX, pinY, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f5c542";
    ctx.fillRect(collarX - 2.5, 3.5, 5, 4);

    // Glowing front lens nozzle
    ctx.fillStyle = "#52ffd8";
    ctx.shadowColor = "#52ffd8";
    ctx.shadowBlur = 10 + p.scopeActivity * 8;
    ctx.fillRect(38, -4, 5, 8);
    ctx.shadowBlur = 0;

    ctx.restore();
    ctx.restore();
  }

  function render() {
    ctx.save();
    if (state.shake > 0) {
      ctx.translate(
        (Math.random() - 0.5) * state.shake,
        (Math.random() - 0.5) * state.shake
      );
    }

    drawBackground(false);
    drawLevel2Obstacles();
    drawSentries(false);
    drawEntities(false);
    drawTorpedoesAndEffects();
    drawPeriscopeLens();
    drawPlayer();

    // Subtle always-visible EXIT beacon so the player can orient toward the objective
    if (state.mode === "playing") {
      const safe = corridors[safeCorridorIndex];
      const ex = W - 122;
      const ey = safe.y + safe.h / 2;
      const pulse = 0.35 + 0.3 * Math.sin(state.time * 3.8);
      ctx.save();
      ctx.strokeStyle = `rgba(82, 255, 216, ${pulse})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ex, ey, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (state.flash > 0) {
      ctx.fillStyle = `rgba(255, 90, 54, ${state.flash * 0.28})`;
      ctx.fillRect(0, 0, W, H);
    }

    drawHUD();

    if (state.mode === "title") {
      drawOverlay(
        "DYNAMIC PERISCOPE",
        "Scan the trench. Zoom to lock targets. Fire torpedoes.",
        "[ CLICK OR PRESS SPACE TO DEPLOY ]"
      );
    } else if (state.mode === "paused") {
      drawOverlay(
        "PAUSED",
        "Take a breather. Your progress is saved.",
        "[ PRESS P OR ESC TO RESUME ]"
      );
    } else if (state.mode === "transition") {
      ctx.save();
      if (state.transitionPhase === "fadeout") {
        const opacity = 1 - state.transitionTimer / 0.7;
        ctx.fillStyle = `rgba(2, 10, 14, ${Math.max(0, Math.min(1, opacity))})`;
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.globalAlpha = Math.min(1, opacity * 1.5);
        ctx.fillStyle = "#52ffd8";
        ctx.font = "bold 28px Consolas, monospace";
        ctx.fillText("DESCENDING TO SECTOR 04", W / 2, H / 2 - 8);
        ctx.fillStyle = "#b8dfe5";
        ctx.font = "14px Consolas, monospace";
        ctx.fillText("RECONFIGURING DEPTH SYSTEMS", W / 2, H / 2 + 24);
      } else {
        const elapsed = 3 - state.transitionTimer;
        const fadeIn = Math.min(1, elapsed / 0.35);
        const fadeOut = Math.min(1, state.transitionTimer / 0.45);
        const opacity = Math.max(0, Math.min(fadeIn, fadeOut));
        const sceneFade = Math.max(0, 1 - elapsed / 0.5);
        ctx.fillStyle = `rgba(2, 10, 14, ${sceneFade})`;
        ctx.fillRect(0, 0, W, H);

        ctx.globalAlpha = opacity;
        ctx.fillStyle = "rgba(5, 22, 29, 0.96)";
        ctx.strokeStyle = "rgba(82, 255, 216, 0.85)";
        ctx.lineWidth = 2;
        ctx.fillRect(W / 2 - 290, H / 2 - 112, 580, 224);
        ctx.strokeRect(W / 2 - 290, H / 2 - 112, 580, 224);

        ctx.textAlign = "center";
        ctx.fillStyle = "#f5c542";
        ctx.font = "bold 12px Consolas, monospace";
        ctx.fillText("MISSION BRIEFING // SECTOR 04", W / 2, H / 2 - 76);
        ctx.fillStyle = "#52ffd8";
        ctx.font = "bold 29px Consolas, monospace";
        ctx.fillText("LEVEL 2: SPLIT CORRIDORS", W / 2, H / 2 - 34);
        ctx.fillStyle = "#d1e8e8";
        ctx.font = "14px Consolas, monospace";
        ctx.fillText("Scan both the UPPER and LOWER lanes to unlock the exit.", W / 2, H / 2 + 4);
        ctx.fillText("Avoid the central bulkhead and four patrolling sentries.", W / 2, H / 2 + 30);
        ctx.fillStyle = "#7debdc";
        ctx.font = "bold 12px Consolas, monospace";
        ctx.fillText("DEPLOYING...", W / 2, H / 2 + 72);
      }
      ctx.restore();
    } else if (state.mode === "levelcomplete") {
      drawOverlay(
        "LEVEL 1 COMPLETE",
        `SCORE: ${state.score}   |   HULL: ${state.hull}%   |   BEST: ${state.highScore}`,
        "[ CLICK OR PRESS SPACE FOR LEVEL 2 ]"
      );
    } else if (state.mode === "win") {
      drawOverlay(
        "YOU WIN!",
        `FINAL SCORE: ${state.score}   |   HULL: ${state.hull}%   |   BEST: ${state.highScore}`,
        "[ CLICK OR PRESS SPACE TO PLAY AGAIN ]"
      );
    } else if (state.mode === "gameover") {
      drawOverlay(
        "HULL BREACHED",
        `FINAL SCORE: ${state.score}   |   BEST: ${state.highScore}`,
        "[ CLICK OR PRESS R TO REDEPLOY ]"
      );
    }

    ctx.restore();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  initAmbient();
  requestAnimationFrame(loop);
})();
