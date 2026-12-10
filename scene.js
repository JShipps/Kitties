(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const runway = document.getElementById('runway');
  const stage = document.getElementById('stage');
  const world = document.getElementById('scene-world');
  const progressBar = document.getElementById('progress-bar');
  const scrollCue = document.getElementById('scroll-cue');

  const fireGlow = document.getElementById('fire-glow');
  const lampGlow = document.getElementById('lamp-glow');
  const fxBack = document.getElementById('fx-back');
  const fxFront = document.getElementById('fx-front');
  const ctxBack = fxBack.getContext('2d');
  const ctxFront = fxFront.getContext('2d');

  const depthLayers = Array.from(document.querySelectorAll('.layer[data-depth]'));

  const mouseActor = document.getElementById('mouse-actor');
  const mouseFlip = document.getElementById('mouse-flip');
  const mouseBob = document.getElementById('mouse-bob');
  const mouseShadow = document.getElementById('mouse-shadow');

  // ---------------------------------------------------------------------------
  // Cat Rig Definitions (matched to pixel-locked 1024x1024 rig geometry)
  // ---------------------------------------------------------------------------
  const cats = [
    {
      id: 1,
      slotEl: document.getElementById('cat-1'),
      rigEl: document.getElementById('cat-1-rig'),
      tailEl: document.getElementById('cat-1-tail'),
      earLeftEl: document.getElementById('cat-1-ear-left'),
      earRightEl: document.getElementById('cat-1-ear-right'),
      irisLeftEl: document.getElementById('cat-1-iris-left'),
      irisRightEl: document.getElementById('cat-1-iris-right'),
      lidLeftEl: document.getElementById('cat-1-lid-left'),
      lidRightEl: document.getElementById('cat-1-lid-right'),
      // Normalized eye socket centers inside the 1:1 cat rig
      leftEyeRig: { x: 0.414, y: 0.354 },
      rightEyeRig: { x: 0.587, y: 0.354 },
      // Smoothed gaze & animation state
      gazeL: { x: 0, y: 0 },
      gazeR: { x: 0, y: 0 },
      lean: 0,
      earL: 0,
      earR: 0,
      earTwitchTimer: 1.8,
      earTwitchSide: 0,
      earTwitchAmp: 0,
      tailPhase: 0.3,
      breathPhase: 0.0,
      blinkTimer: 2.9,
      blinkProgress: -1, // -1 = open, 0..1 = blinking
      tailBaseDir: -1,   // left side tail
    },
    {
      id: 2,
      slotEl: document.getElementById('cat-2'),
      rigEl: document.getElementById('cat-2-rig'),
      tailEl: document.getElementById('cat-2-tail'),
      earLeftEl: document.getElementById('cat-2-ear-left'),
      earRightEl: document.getElementById('cat-2-ear-right'),
      irisLeftEl: document.getElementById('cat-2-iris-left'),
      irisRightEl: document.getElementById('cat-2-iris-right'),
      lidLeftEl: document.getElementById('cat-2-lid-left'),
      lidRightEl: document.getElementById('cat-2-lid-right'),
      leftEyeRig: { x: 0.422, y: 0.364 },
      rightEyeRig: { x: 0.580, y: 0.364 },
      gazeL: { x: 0, y: 0 },
      gazeR: { x: 0, y: 0 },
      lean: 0,
      earL: 0,
      earR: 0,
      earTwitchTimer: 3.1,
      earTwitchSide: 1,
      earTwitchAmp: 0,
      tailPhase: 2.1,
      breathPhase: 1.7,
      blinkTimer: 4.6,
      blinkProgress: -1,
      tailBaseDir: 1,    // right side tail
    },
  ];

  // ---------------------------------------------------------------------------
  // Scroll-Driven Mouse Path (Catmull-Rom spline in % of 16:9 scene-world)
  // Designed so the mouse enters left, darts past Cat 1, weaves BETWEEN both
  // cats (triggering binocular cross-tracking!), scurries past Cat 2, doubles
  // back playfully along the front edge of the rug, then dashes off to the right!
  // ---------------------------------------------------------------------------
  const MOUSE_WAYPOINTS = [
    { x: 18.0, y: 84.5 }, // p = 0.00 — peeking near the warm hearth armchair
    { x: 28.0, y: 88.2 }, // p = 0.125 — hopping onto the left rug tassels
    { x: 38.8, y: 88.8 }, // p = 0.250 — boldly right in front of Cat 1's paws
    { x: 50.0, y: 76.8 }, // p = 0.375 — dashing up right BETWEEN both cats!
    { x: 64.5, y: 85.2 }, // p = 0.500 — scurrying in front of Cat 2
    { x: 74.0, y: 89.8 }, // p = 0.625 — looping wide to the right edge of rug
    { x: 51.0, y: 92.0 }, // p = 0.750 — cheeky reverse dash back across the front!
    { x: 34.5, y: 89.2 }, // p = 0.875 — teasing Cat 1 one last time before turning
    { x: 82.0, y: 84.8 }, // p = 1.000 — zooming off toward the cozy bookshelf!
  ];

  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      (2 * p1) +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }

  function sampleMousePath(u) {
    const clamped = Math.max(0, Math.min(1, u));
    const segs = MOUSE_WAYPOINTS.length - 1;
    const scaled = clamped * segs;
    const i = Math.min(segs - 1, Math.floor(scaled));
    const t = scaled - i;

    const p0 = MOUSE_WAYPOINTS[Math.max(0, i - 1)];
    const p1 = MOUSE_WAYPOINTS[i];
    const p2 = MOUSE_WAYPOINTS[Math.min(segs, i + 1)];
    const p3 = MOUSE_WAYPOINTS[Math.min(segs, i + 2)];

    return {
      x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
      y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
    };
  }

  // ---------------------------------------------------------------------------
  // Atmospheric Canvas Particles (Window Stars, Fairy Lights, Embers, Dust Motes)
  // ---------------------------------------------------------------------------
  let worldW = 1600;
  let worldH = 900;

  // Starfield strictly inside the two window pane rectangles (normalized world coords)
  const WINDOW_PANES = [
    { x0: 0.395, y0: 0.208, x1: 0.491, y1: 0.47 },
    { x0: 0.509, y0: 0.208, x1: 0.604, y1: 0.47 },
  ];

  const stars = Array.from({ length: 44 }, (_, idx) => {
    const pane = WINDOW_PANES[idx % 2];
    return {
      x: pane.x0 + Math.random() * (pane.x1 - pane.x0),
      y: pane.y0 + Math.random() * (pane.y1 - pane.y0),
      r: 0.6 + Math.random() * 1.45,
      phase: Math.random() * Math.PI * 2,
      speed: 1.1 + Math.random() * 2.1,
    };
  });

  // Fairy light bulb coordinates hugging the window frame arch & sides
  const fairyBulbs = [
    // Left vertical drop
    [0.373, 0.445], [0.374, 0.405], [0.375, 0.365], [0.376, 0.325],
    [0.377, 0.285], [0.377, 0.245], [0.378, 0.205],
    // Top garland drape
    [0.392, 0.175], [0.422, 0.188], [0.455, 0.193], [0.486, 0.174],
    [0.514, 0.184], [0.548, 0.192], [0.580, 0.186], [0.610, 0.172],
    // Right vertical drop
    [0.625, 0.205], [0.626, 0.245], [0.626, 0.285], [0.627, 0.325],
    [0.627, 0.365], [0.628, 0.405], [0.629, 0.445],
  ].map(([x, y]) => ({
    x, y,
    phase: Math.random() * Math.PI * 2,
    speed: 1.4 + Math.random() * 1.8,
  }));

  // Rising fireplace embers inside hearth arch (x: 0.155..0.220, y: 0.61..0.72)
  const embers = Array.from({ length: 24 }, () => ({
    x: 0.162 + Math.random() * 0.052,
    y: 0.64 + Math.random() * 0.08,
    vx: (Math.random() - 0.5) * 0.006,
    vy: -(0.018 + Math.random() * 0.026),
    r: 0.8 + Math.random() * 1.7,
    life: Math.random(),
    wobble: Math.random() * Math.PI * 2,
  }));

  // Floating warm dust motes across the room
  const dustMotes = Array.from({ length: 34 }, () => ({
    x: 0.08 + Math.random() * 0.84,
    y: 0.14 + Math.random() * 0.72,
    vx: (Math.random() - 0.5) * 0.004,
    vy: -(0.002 + Math.random() * 0.004),
    r: 0.9 + Math.random() * 1.9,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.14 + Math.random() * 0.28,
  }));

  // Dynamic dust puffs kicked up behind the scurrying mouse
  const mousePuffs = [];

  // Occasional shooting star across the starry window
  let shootingStar = { active: false, timer: 4.5, x: 0.42, y: 0.24, vx: 0.09, vy: 0.045, life: 0 };

  function resizeCanvases() {
    const rect = world.getBoundingClientRect();
    worldW = Math.max(320, Math.round(rect.width));
    worldH = Math.max(180, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [fxBack, fxFront]) {
      c.width = Math.round(worldW * dpr);
      c.height = Math.round(worldH * dpr);
      const cx = c.getContext('2d');
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }
  resizeCanvases();
  window.addEventListener('resize', resizeCanvases, { passive: true });

  // ---------------------------------------------------------------------------
  // Subtle Pointer Parallax (enhances 2.5D room depth without stealing eyes)
  // ---------------------------------------------------------------------------
  let targetPtrX = 0;
  let targetPtrY = 0;
  let curPtrX = 0;
  let curPtrY = 0;

  window.addEventListener('pointermove', (e) => {
    if (reducedMotion) return;
    targetPtrX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    targetPtrY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  }, { passive: true });

  window.addEventListener('pointerleave', () => {
    targetPtrX = 0;
    targetPtrY = 0;
  });

  // ---------------------------------------------------------------------------
  // Scroll Progress & Live Mouse Kinematics
  // ---------------------------------------------------------------------------
  function readScrollProgress() {
    const rect = runway.getBoundingClientRect();
    const scrollable = Math.max(1, rect.height - window.innerHeight);
    return Math.max(0, Math.min(1, -rect.top / scrollable));
  }

  let curProgress = readScrollProgress();
  let prevMousePos = sampleMousePath(curProgress);
  let mouseFacing = 1;        // +1 facing right, -1 facing left
  let smoothFacing = 1;       // smoothly flips scaleX(-1..+1)
  let scurryPhase = 0;
  let smoothSpeed = 0;
  let lastTime = performance.now();
  let puffCooldown = 0;

  // Expose helper for automated QA / debugging
  window.__KGS_SCENE = {
    setProgress(p) {
      const scrollable = Math.max(1, runway.offsetHeight - window.innerHeight);
      window.scrollTo(0, Math.max(0, Math.min(1, p)) * scrollable);
    },
  };

  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const tSec = now * 0.001;

    // 1. Smooth scroll progress
    const targetP = readScrollProgress();
    const prevP = curProgress;
    curProgress += (targetP - curProgress) * (reducedMotion ? 0.35 : 0.14);
    const p = curProgress;
    const dp = p - prevP;

    if (progressBar) {
      progressBar.style.width = `${(p * 100).toFixed(2)}%`;
    }
    if (scrollCue) {
      scrollCue.classList.toggle('is-hidden', p > 0.035);
    }

    // 2. Smooth 2.5D pointer + gentle scroll depth parallax
    curPtrX += (targetPtrX - curPtrX) * 0.06;
    curPtrY += (targetPtrY - curPtrY) * 0.06;

    for (const el of depthLayers) {
      const d = Number(el.dataset.depth || 0);
      const px = reducedMotion ? 0 : -curPtrX * d * 18;
      const py = reducedMotion ? 0 : -curPtrY * d * 10;
      // Subtle vertical breathing with scroll so the room feels genuinely 2.5D
      const sy = reducedMotion ? 0 : (p - 0.5) * d * -14;
      const sc = reducedMotion ? 1 : 1 + d * 0.018 * Math.sin(p * Math.PI);
      el.style.transform = `translate3d(${px.toFixed(2)}px, ${(py + sy).toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
    }

    // 3. Evaluate Mouse position & scurry kinematics along spline
    const mPos = sampleMousePath(p);
    const mdx = mPos.x - prevMousePos.x;
    const mdy = mPos.y - prevMousePos.y;
    const instantSpeed = Math.sqrt(mdx * mdx + mdy * mdy) / Math.max(0.001, dt);
    smoothSpeed += (instantSpeed - smoothSpeed) * 0.18;
    prevMousePos = mPos;

    // Determine facing direction cleanly from actual motion (or path tangent if stationary at p=0/1)
    if (Math.abs(mdx) > 0.015) {
      mouseFacing = mdx >= 0 ? 1 : -1;
    } else if (Math.abs(dp) < 0.0001) {
      const ahead = sampleMousePath(Math.min(1, p + 0.01));
      const behind = sampleMousePath(Math.max(0, p - 0.01));
      if (Math.abs(ahead.x - behind.x) > 0.01) {
        mouseFacing = ahead.x >= behind.x ? 1 : -1;
      }
    }
    smoothFacing += (mouseFacing - smoothFacing) * 0.22;
    // Keep visual scaleX non-degenerate while flipping quickly
    const flipScaleX = Math.abs(smoothFacing) < 0.12
      ? (smoothFacing >= 0 ? 0.12 : -0.12)
      : smoothFacing;

    // Scurry animation energy
    const runEnergy = Math.min(1, smoothSpeed / 26);
    scurryPhase += dt * (4.5 + runEnergy * 24);
    const hopY = reducedMotion
      ? 0
      : -(Math.abs(Math.sin(scurryPhase)) * 7.5 * runEnergy) - Math.sin(tSec * 3.1) * 0.9 * (1 - runEnergy);
    const runTilt = reducedMotion
      ? 0
      : Math.sin(scurryPhase * 2) * 4.2 * runEnergy + Math.sin(tSec * 2.2) * 0.8 * (1 - runEnergy);

    // Perspective depth scaling: deeper on rug (y~76%) -> slightly smaller; front (y~92%) -> slightly larger
    const perspScale = 0.84 + Math.max(0, Math.min(1, (mPos.y - 74) / 20)) * 0.28;

    mouseActor.style.left = `${mPos.x.toFixed(3)}%`;
    mouseActor.style.top = `${mPos.y.toFixed(3)}%`;
    mouseActor.style.transform = `translate(-50%, -72%) scale(${perspScale.toFixed(4)})`;
    mouseFlip.style.transform = `scaleX(${flipScaleX.toFixed(4)})`;
    mouseBob.style.transform = `translate3d(0, ${hopY.toFixed(2)}px, 0) rotate(${runTilt.toFixed(2)}deg)`;

    const shadowScale = 1 - Math.abs(hopY) * 0.025;
    mouseShadow.style.transform = `translateX(-50%) scale(${shadowScale.toFixed(3)})`;
    mouseShadow.style.opacity = (0.85 - Math.abs(hopY) * 0.03).toFixed(3);

    // Emit tiny warm rug dust puffs behind mouse paws when scrolling briskly
    puffCooldown -= dt;
    if (!reducedMotion && runEnergy > 0.32 && puffCooldown <= 0) {
      puffCooldown = 0.065;
      mousePuffs.push({
        x: mPos.x / 100 - mouseFacing * 0.025,
        y: mPos.y / 100 + 0.012,
        vx: -mouseFacing * (0.012 + Math.random() * 0.016),
        vy: -(0.008 + Math.random() * 0.012),
        r: 2.2 + Math.random() * 2.4,
        life: 1,
      });
    }

    // 4. Live Binocular Eye Tracking, Ear Twitches, Tail Swishing, Blinks & Breathing for BOTH Cats!
    // Measure world rect once per frame (or compute cleanly in pixel space relative to viewport)
    const worldRect = world.getBoundingClientRect();
    const mouseClientX = worldRect.left + (mPos.x / 100) * worldRect.width;
    const mouseClientY = worldRect.top + ((mPos.y - 2.2) / 100) * worldRect.height;

    for (const cat of cats) {
      const rigRect = cat.rigEl.getBoundingClientRect();
      const rigW = Math.max(1, rigRect.width);
      const rigH = Math.max(1, rigRect.height);

      // Compute exact eye centers in client pixels
      const eyeLX = rigRect.left + cat.leftEyeRig.x * rigW;
      const eyeLY = rigRect.top + cat.leftEyeRig.y * rigH;
      const eyeRX = rigRect.left + cat.rightEyeRig.x * rigW;
      const eyeRY = rigRect.top + cat.rightEyeRig.y * rigH;

      // Distance from this cat's nose to the mouse (normalized by rig height)
      const catCenterX = rigRect.left + 0.5 * rigW;
      const catCenterY = rigRect.top + 0.52 * rigH;
      const dxCat = mouseClientX - catCenterX;
      const dyCat = mouseClientY - catCenterY;
      const distNorm = Math.sqrt(dxCat * dxCat + dyCat * dyCat) / Math.max(120, rigH);
      // Excitement factor: 0 when mouse is far, 1 when mouse is right in front of this cat!
      const excitement = Math.max(0, Math.min(1, 1.35 - distNorm * 0.85));

      // Compute individual gaze vectors for left eye and right eye (true binocular convergence!)
      const computeEyeOffset = (exPx, eyPx) => {
        const vx = mouseClientX - exPx;
        const vy = mouseClientY - eyPx;
        // Scale sensitivity by viewport/rig so full range is expressive & unmistakable
        const refRangeX = Math.max(160, worldRect.width * 0.24);
        const refRangeY = Math.max(120, worldRect.height * 0.24);
        // Smooth nonlinear curve (atan-like) so nearby mouse gives crisp eye angle without snapping
        const nx = Math.tanh(vx / refRangeX);
        const ny = Math.tanh(vy / refRangeY);

        // Add subtle velocity look-ahead when scrolling briskly
        const leadX = Math.max(-0.14, Math.min(0.14, (mdx * 0.045)));
        const leadY = Math.max(-0.10, Math.min(0.10, (mdy * 0.045)));

        // Expressive clamped percentages of the 88px iris box (stays cleanly behind sclera window!)
        const tx = Math.max(-23, Math.min(23, (nx + leadX) * 23));
        const ty = Math.max(-16, Math.min(24, (ny + leadY) * 22));
        return { x: tx, y: ty };
      };

      const targetL = computeEyeOffset(eyeLX, eyeLY);
      const targetR = computeEyeOffset(eyeRX, eyeRY);

      const eyeEase = reducedMotion ? 0.3 : 0.22;
      cat.gazeL.x += (targetL.x - cat.gazeL.x) * eyeEase;
      cat.gazeL.y += (targetL.y - cat.gazeL.y) * eyeEase;
      cat.gazeR.x += (targetR.x - cat.gazeR.x) * eyeEase;
      cat.gazeR.y += (targetR.y - cat.gazeR.y) * eyeEase;

      cat.irisLeftEl.style.transform = `translate3d(${cat.gazeL.x.toFixed(2)}%, ${cat.gazeL.y.toFixed(2)}%, 0)`;
      cat.irisRightEl.style.transform = `translate3d(${cat.gazeR.x.toFixed(2)}%, ${cat.gazeR.y.toFixed(2)}%, 0)`;

      // Independent natural blinking (pauses momentarily during peak hunting focus!)
      if (!reducedMotion) {
        if (cat.blinkProgress < 0) {
          cat.blinkTimer -= dt * (1 - excitement * 0.45);
          if (cat.blinkTimer <= 0) {
            cat.blinkProgress = 0;
            cat.blinkTimer = 3.2 + Math.random() * 3.8;
          }
        } else {
          cat.blinkProgress += dt / 0.17; // crisp ~170ms feline blink
          if (cat.blinkProgress >= 1) {
            cat.blinkProgress = -1;
            cat.lidLeftEl.style.transform = 'scaleY(0)';
            cat.lidLeftEl.style.opacity = '0';
            cat.lidRightEl.style.transform = 'scaleY(0)';
            cat.lidRightEl.style.opacity = '0';
          } else {
            const closeAmt = Math.sin(cat.blinkProgress * Math.PI);
            const tf = `scaleY(${closeAmt.toFixed(3)})`;
            const op = closeAmt > 0.05 ? '1' : '0';
            cat.lidLeftEl.style.transform = tf;
            cat.lidLeftEl.style.opacity = op;
            cat.lidRightEl.style.transform = tf;
            cat.lidRightEl.style.opacity = op;
          }
        }
      }

      // Independent Ear Swiveling toward mouse + spontaneous feline ear flicks!
      const horizLook = Math.tanh(dxCat / Math.max(160, worldRect.width * 0.28));
      let targetEarL = horizLook * 4.5 - excitement * 2.2;
      let targetEarR = horizLook * 4.5 + excitement * 2.2;

      if (!reducedMotion) {
        cat.earTwitchTimer -= dt * (1 + excitement * 0.8);
        if (cat.earTwitchTimer <= 0) {
          cat.earTwitchSide = Math.random() < 0.5 ? 0 : 1;
          cat.earTwitchAmp = 1.0;
          cat.earTwitchTimer = 2.4 + Math.random() * 4.2;
        }
        if (cat.earTwitchAmp > 0.005) {
          cat.earTwitchAmp *= Math.pow(0.012, dt);
          const flick = Math.sin(cat.earTwitchAmp * Math.PI * 3.2) * cat.earTwitchAmp * 8.5;
          if (cat.earTwitchSide === 0) targetEarL -= flick;
          else targetEarR += flick;
        }
      }

      cat.earL += (targetEarL - cat.earL) * 0.18;
      cat.earR += (targetEarR - cat.earR) * 0.18;
      cat.earLeftEl.style.transform = `rotate(${cat.earL.toFixed(2)}deg)`;
      cat.earRightEl.style.transform = `rotate(${cat.earR.toFixed(2)}deg)`;

      // Expressive Swaying Tail (lazy cozy sway -> excited hunting swish when mouse is close!)
      if (!reducedMotion) {
        cat.tailPhase += dt * (1.7 + excitement * 3.2 + runEnergy * 1.4);
        const tailAmp = 6.5 + excitement * 7.5;
        const tailAngle = Math.sin(cat.tailPhase) * tailAmp + Math.sin(cat.tailPhase * 2.1) * 2.2 * excitement;
        cat.tailEl.style.transform = `rotate(${(tailAngle * cat.tailBaseDir).toFixed(2)}deg)`;

        // Cozy breathing & subtle hunting lean toward the mouse
        cat.breathPhase += dt * 1.55;
        const breathY = 1 + Math.sin(cat.breathPhase) * 0.0075;
        const breathX = 1 - Math.sin(cat.breathPhase) * 0.0035;
        const targetLean = horizLook * (1.8 + excitement * 1.6);
        cat.lean += (targetLean - cat.lean) * 0.08;
        cat.rigEl.style.transform = `rotate(${cat.lean.toFixed(2)}deg) scale(${breathX.toFixed(4)}, ${breathY.toFixed(4)})`;
      }
    }

    // 5. Cozy Room Ambient Animations (Firelight flicker, Lamp pulse, Window Stars, Fairy Lights, Embers, Dust)
    if (!reducedMotion) {
      const fireFlicker = 0.78 + 0.14 * Math.sin(tSec * 7.3) + 0.08 * Math.sin(tSec * 13.7 + 1.1);
      fireGlow.style.opacity = fireFlicker.toFixed(3);
      fireGlow.style.transform = `scale(${(0.96 + fireFlicker * 0.07).toFixed(3)})`;

      const lampPulse = 0.84 + 0.12 * Math.sin(tSec * 1.6);
      lampGlow.style.opacity = lampPulse.toFixed(3);

      // --- Back Canvas (Window Stars, Shooting Star, Fairy Lights, Fireplace Embers) ---
      ctxBack.clearRect(0, 0, worldW, worldH);

      // Twinkling window stars
      for (const s of stars) {
        const a = 0.2 + 0.72 * (0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase));
        ctxBack.fillStyle = `rgba(224, 238, 255, ${a.toFixed(3)})`;
        ctxBack.beginPath();
        ctxBack.arc(s.x * worldW, s.y * worldH, s.r, 0, Math.PI * 2);
        ctxBack.fill();
      }

      // Occasional gentle shooting star clipped inside the window panes
      if (!shootingStar.active) {
        shootingStar.timer -= dt;
        if (shootingStar.timer <= 0) {
          shootingStar = {
            active: true,
            timer: 7 + Math.random() * 8,
            x: 0.405 + Math.random() * 0.07,
            y: 0.22 + Math.random() * 0.08,
            vx: 0.13,
            vy: 0.055,
            life: 1,
          };
        }
      } else {
        shootingStar.x += shootingStar.vx * dt;
        shootingStar.y += shootingStar.vy * dt;
        shootingStar.life -= dt * 1.35;
        if (shootingStar.life <= 0 || shootingStar.x > 0.60) {
          shootingStar.active = false;
        } else {
          ctxBack.save();
          ctxBack.beginPath();
          for (const pane of WINDOW_PANES) {
            ctxBack.rect(pane.x0 * worldW, pane.y0 * worldH, (pane.x1 - pane.x0) * worldW, (pane.y1 - pane.y0) * worldH);
          }
          ctxBack.clip();
          const sx = shootingStar.x * worldW;
          const sy = shootingStar.y * worldH;
          const grad = ctxBack.createLinearGradient(sx, sy, sx - 42, sy - 18);
          grad.addColorStop(0, `rgba(255, 250, 230, ${(shootingStar.life * 0.9).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(200, 225, 255, 0)');
          ctxBack.strokeStyle = grad;
          ctxBack.lineWidth = 1.6;
          ctxBack.beginPath();
          ctxBack.moveTo(sx, sy);
          ctxBack.lineTo(sx - 42, sy - 18);
          ctxBack.stroke();
          ctxBack.restore();
        }
      }

      // Warm twinkling fairy lights around the window frame
      for (const b of fairyBulbs) {
        const glow = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * b.speed + b.phase));
        const bx = b.x * worldW;
        const by = b.y * worldH;
        const rad = 5 + glow * 6.5;
        const g = ctxBack.createRadialGradient(bx, by, 0, bx, by, rad);
        g.addColorStop(0, `rgba(255, 238, 185, ${(0.55 * glow).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(255, 196, 105, ${(0.22 * glow).toFixed(3)})`);
        g.addColorStop(1, 'rgba(255, 180, 90, 0)');
        ctxBack.fillStyle = g;
        ctxBack.beginPath();
        ctxBack.arc(bx, by, rad, 0, Math.PI * 2);
        ctxBack.fill();
      }

      // Glowing rising fireplace embers
      for (const e of embers) {
        e.life -= dt * 0.55;
        e.wobble += dt * 4.2;
        e.x += (e.vx + Math.sin(e.wobble) * 0.004) * dt;
        e.y += e.vy * dt;
        if (e.life <= 0 || e.y < 0.56) {
          e.x = 0.162 + Math.random() * 0.052;
          e.y = 0.69 + Math.random() * 0.03;
          e.life = 0.7 + Math.random() * 0.3;
        }
        const a = Math.sin(e.life * Math.PI) * 0.85;
        ctxBack.fillStyle = `rgba(255, 196, 92, ${a.toFixed(3)})`;
        ctxBack.beginPath();
        ctxBack.arc(e.x * worldW, e.y * worldH, e.r, 0, Math.PI * 2);
        ctxBack.fill();
      }

      // --- Front Canvas (Floating Golden Dust Motes & Mouse Scurry Dust Puffs) ---
      ctxFront.clearRect(0, 0, worldW, worldH);

      for (const m of dustMotes) {
        m.phase += dt * 0.9;
        m.x += (m.vx + Math.sin(m.phase) * 0.0018) * dt;
        m.y += m.vy * dt;
        if (m.y < 0.08) { m.y = 0.84; m.x = 0.08 + Math.random() * 0.84; }
        if (m.x < 0.04) m.x = 0.96;
        if (m.x > 0.96) m.x = 0.04;
        const a = m.alpha * (0.55 + 0.45 * Math.sin(m.phase * 1.4));
        ctxFront.fillStyle = `rgba(255, 232, 186, ${a.toFixed(3)})`;
        ctxFront.beginPath();
        ctxFront.arc(m.x * worldW, m.y * worldH, m.r, 0, Math.PI * 2);
        ctxFront.fill();
      }

      for (let i = mousePuffs.length - 1; i >= 0; i--) {
        const pf = mousePuffs[i];
        pf.x += pf.vx * dt;
        pf.y += pf.vy * dt;
        pf.r += dt * 7.5;
        pf.life -= dt * 2.1;
        if (pf.life <= 0) {
          mousePuffs.splice(i, 1);
          continue;
        }
        ctxFront.fillStyle = `rgba(246, 226, 198, ${(pf.life * 0.32).toFixed(3)})`;
        ctxFront.beginPath();
        ctxFront.arc(pf.x * worldW, pf.y * worldH, pf.r, 0, Math.PI * 2);
        ctxFront.fill();
      }
    }

    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();
