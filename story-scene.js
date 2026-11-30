(() => {
  'use strict';
  const T = window.__T;
  if (!T) return;

  const {
    WebGLRenderer, Scene, PerspectiveCamera, Fog,
    HemisphereLight, DirectionalLight, PointLight,
    PlaneGeometry, CylinderGeometry, BoxGeometry, SphereGeometry, CircleGeometry, ConeGeometry, IcosahedronGeometry, TubeGeometry,
    QuadraticBezierCurve3, CatmullRomCurve3, BufferGeometry, Float32BufferAttribute, mergeGeometries,
    Mesh, InstancedMesh, Group, Sprite, Points, CanvasTexture,
    MeshLambertMaterial, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, SpriteMaterial, PointsMaterial,
    Color, Vector3, Quaternion, Matrix4, AdditiveBlending, BackSide, DoubleSide,
    SRGBColorSpace, RepeatWrapping, EquirectangularReflectionMapping, ACESFilmicToneMapping, PCFShadowMap
  } = T;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };
  const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
  const UP = v3(0, 1, 0);

  const storyEl = $('#story');
  const canvas = $('#gl');
  const cards = $$('.card', storyEl);
  const railBtns = $$('.rail button', storyEl);
  const hintEl = $('.hint', storyEl);

  const getScrollU = () => {
    const r = storyEl.getBoundingClientRect();
    return clamp(-r.top / Math.max(1, storyEl.offsetHeight - innerHeight));
  };

  function updateCards(u) {
    let activeIdx = 0;
    let bestDist = 9;
    cards.forEach((card, idx) => {
      const target = +card.dataset.c;
      const d = u - target;
      const op = smoothstep(0, 0.55, clamp(1 - Math.abs(d) / 0.085));
      card.style.opacity = op;
      card.style.transform = `translate3d(0,${clamp(-d * 600, -60, 60)}px,0)`;
      card.style.visibility = op < 0.01 ? 'hidden' : 'visible';
      card.style.pointerEvents = op > 0.6 ? 'auto' : 'none';
      if (Math.abs(d) < bestDist) {
        bestDist = Math.abs(d);
        activeIdx = idx;
      }
    });
    railBtns.forEach((b, idx) => b.classList.toggle('on', idx === activeIdx));
    if (hintEl) hintEl.style.opacity = u < 0.02 ? 1 : 0;
  }

  railBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      exitExploreMode();
      scrollTo({
        top: storyEl.offsetTop + (+btn.dataset.c) * (storyEl.offsetHeight - innerHeight),
        behavior: reduceMotion ? 'auto' : 'smooth'
      });
    });
  });

  // Renderer setup with realistic tone mapping and soft shadows
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    storyEl.classList.add('nogl');
    return;
  }
  const isMobile = innerWidth < 760;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  // Deterministic PRNG
  let seed = 1337;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Procedural Canvas Textures for PBR Realism
  function makeRadialTex(stops, size = 128) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  function makeNoiseTex(baseHex, speckA, speckB, repeatX, repeatY, size = 256, streaks = false) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3800; i++) {
      ctx.fillStyle = rand() < 0.5 ? speckA : speckB;
      const x = rand() * size;
      const y = rand() * size;
      const w = streaks ? 1 + rand() * 3 : 1 + rand() * 2.5;
      const h = streaks ? 6 + rand() * 14 : 1 + rand() * 2.5;
      ctx.fillRect(x, y, w, h);
    }
    const tex = new CanvasTexture(c);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  function makeRoofTileTex() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#9f472c';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, y + 13, 128, 3);
      for (let x = 0; x < 128; x += 16) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255,210,170,0.08)' : 'rgba(60,15,5,0.1)';
        ctx.fillRect(x + 1, y + 1, 14, 12);
      }
    }
    const tex = new CanvasTexture(c);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(3, 3);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  function makeEnvMap() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#3a6db0');
    g.addColorStop(0.45, '#b8d7eb');
    g.addColorStop(0.52, '#d8c3a5');
    g.addColorStop(0.65, '#6b6a4e');
    g.addColorStop(1, '#343b2a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    const tex = new CanvasTexture(c);
    tex.mapping = EquirectangularReflectionMapping;
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  function makeCloudTex() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 112;
    const ctx = c.getContext('2d');
    for (let i = 0; i < 14; i++) {
      const x = 36 + rand() * 184;
      const y = 38 + rand() * 34;
      const r = 20 + rand() * 32;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.48)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 112);
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  const pulseTex = makeRadialTex([
    [0, 'rgba(255,255,255,1)'],
    [0.2, 'rgba(255,220,105,0.95)'],
    [0.5, 'rgba(255,155,40,0.38)'],
    [1, 'rgba(255,130,20,0)']
  ]);
  const sunGlowTex = makeRadialTex([
    [0, 'rgba(255,255,255,1)'],
    [0.22, 'rgba(255,235,185,0.75)'],
    [0.58, 'rgba(255,195,115,0.18)'],
    [1, 'rgba(255,180,90,0)']
  ]);
  const winGlowTex = makeRadialTex([
    [0, 'rgba(255,222,140,0.92)'],
    [0.48, 'rgba(255,185,85,0.32)'],
    [1, 'rgba(255,160,50,0)']
  ]);

  const terrainTex = makeNoiseTex('#ffffff', 'rgba(0,0,0,0.08)', 'rgba(255,255,255,0.07)', 46, 46, 256);
  const asphaltTex = makeNoiseTex('#3e4248', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.14)', 2, 32, 256, false);
  const gravelTex = makeNoiseTex('#95938c', 'rgba(255,255,255,0.16)', 'rgba(30,30,30,0.18)', 14, 14, 256);
  const concreteTex = makeNoiseTex('#cfd3d6', 'rgba(0,0,0,0.07)', 'rgba(255,255,255,0.08)', 2, 4, 128);
  const roofTex = makeRoofTileTex();

  // Scene, Fog & Environment
  const scene = new Scene();
  scene.fog = new Fog(0xf0c090, 110, 580);
  scene.environment = makeEnvMap();

  const camera = new PerspectiveCamera(54, 1, 0.5, 2600);
  const hemiLight = new HemisphereLight(0xbfdfff, 0x7c7456, 1.0);
  scene.add(hemiLight);

  const sunLight = new DirectionalLight(0xffffff, 1.5);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.height = isMobile ? 1024 : 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 420;
  const sBounds = 115;
  sunLight.shadow.camera.left = -sBounds;
  sunLight.shadow.camera.right = sBounds;
  sunLight.shadow.camera.top = sBounds;
  sunLight.shadow.camera.bottom = -sBounds;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight, sunLight.target);

  const villageKeyLight = new PointLight(0xffb86c, 0, 110, 1.7);
  scene.add(villageKeyLight);

  // Height function for Deccan plateau rolling hills with flat corridor
  const terrainHeight = (x, z) => {
    const hills =
      Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017) * 7.5 +
      Math.sin(x * 0.05 + z * 0.031) * 3.1 +
      Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.0;
    return hills * smoothstep(16, 58, Math.abs(x));
  };

  // Smooth-shaded, textured terrain
  {
    const geo = new PlaneGeometry(1400, 1500, 150, 160);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -270);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const tmp = new Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y);

      const elev = clamp((y + 4) / 16);
      const micro = Math.sin(x * 0.28) * Math.sin(z * 0.24) * 0.03 + Math.sin(x * 0.06 + z * 0.08) * 0.04;
      const corr = smoothstep(9, 46, Math.abs(x));
      // Deccan red-ochre corridor -> olive scrub hills
      const r = lerp(0.58 + micro, lerp(0.44, 0.31, elev) + micro, corr);
      const g = lerp(0.39 + micro, lerp(0.45, 0.43, elev) + micro, corr);
      const b = lerp(0.24 + micro * 0.5, lerp(0.26, 0.22, elev) + micro * 0.5, corr);
      tmp.setRGB(r, g, b, SRGBColorSpace);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const terrain = new Mesh(
      geo,
      new MeshStandardMaterial({
        vertexColors: true,
        map: terrainTex,
        roughness: 0.92,
        metalness: 0.02
      })
    );
    terrain.receiveShadow = true;
    scene.add(terrain);
  }

  // Village Asphalt Road + Shoulders + Center Markings
  {
    const roadShoulder = new Mesh(
      new PlaneGeometry(8.2, 230),
      new MeshStandardMaterial({ map: gravelTex, color: 0xb7aa96, roughness: 0.95 })
    );
    roadShoulder.rotation.x = -Math.PI / 2;
    roadShoulder.position.set(-8, 0.04, -525);
    roadShoulder.receiveShadow = true;
    scene.add(roadShoulder);

    const road = new Mesh(
      new PlaneGeometry(6.0, 230),
      new MeshStandardMaterial({ map: asphaltTex, roughness: 0.85, metalness: 0.05 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(-8, 0.07, -525);
    road.receiveShadow = true;
    scene.add(road);

    for (let z = -420; z >= -630; z -= 9) {
      const dash = new Mesh(new PlaneGeometry(0.18, 4.2), new MeshBasicMaterial({ color: 0xebe5d5 }));
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(-8, 0.09, z);
      scene.add(dash);
    }
  }

  // Sky Dome, Sun, Stars & Clouds
  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { top: { value: new Color() }, hor: { value: new Color() } },
    vertexShader: 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `
      uniform vec3 top; uniform vec3 hor; varying vec3 vD;
      void main(){
        float h = normalize(vD).y;
        vec3 col = mix(hor, top, smoothstep(0.0, 0.58, h));
        col = mix(col, hor * 0.82, smoothstep(0.0, -0.22, h));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  const skyDome = new Mesh(new SphereGeometry(1550, 28, 18), skyMat);
  skyDome.renderOrder = -3;
  scene.add(skyDome);

  const sunDisc = new Mesh(
    new CircleGeometry(22, 32),
    new MeshBasicMaterial({ color: 0xfff3cf, fog: false, depthWrite: false })
  );
  sunDisc.renderOrder = -2;
  scene.add(sunDisc);

  const sunHalo = new Sprite(new SpriteMaterial({ map: sunGlowTex, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
  sunHalo.scale.set(420, 420, 1);
  sunHalo.renderOrder = -2;
  scene.add(sunHalo);

  // Realistic Full Moon + soft silver halo for dusk/night
  const moonTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    const g = ctx.createRadialGradient(112, 108, 14, 128, 128, 96);
    g.addColorStop(0, '#fffef7');
    g.addColorStop(0.68, '#e8eef8');
    g.addColorStop(1, '#9fb0c9');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    // Subtle lunar mare & craters
    [[96, 98, 22], [156, 86, 18], [152, 148, 26], [106, 162, 15], [134, 62, 12]].forEach(([mx, my, mr]) => {
      ctx.fillStyle = 'rgba(110,126,150,0.22)';
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  })();

  const moonHalo = new Sprite(new SpriteMaterial({
    map: makeRadialTex([[0, 'rgba(210,228,255,0.45)'], [0.45, 'rgba(160,190,245,0.12)'], [1, 'rgba(120,160,230,0)']]),
    transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, opacity: 0
  }));
  moonHalo.scale.set(220, 220, 1);
  moonHalo.renderOrder = -2;
  scene.add(moonHalo);

  const moonSprite = new Sprite(new SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
  moonSprite.scale.set(76, 76, 1);
  moonSprite.renderOrder = -1;
  scene.add(moonSprite);

  const starGeo = new BufferGeometry();
  const starPts = [];
  for (let i = 0; i < 650; i++) {
    const a = rand() * Math.PI * 2;
    const el = 0.08 + rand() * 1.25;
    const R = 1420;
    starPts.push(Math.cos(a) * Math.cos(el) * R, Math.sin(el) * R, Math.sin(a) * Math.cos(el) * R);
  }
  starGeo.setAttribute('position', new Float32BufferAttribute(starPts, 3));
  const stars = new Points(starGeo, new PointsMaterial({ size: 2.2, sizeAttenuation: false, color: 0xffffff, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  const cloudTex = makeCloudTex();
  const clouds = [];
  for (let i = 0; i < (isMobile ? 10 : 18); i++) {
    const sp = new Sprite(new SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.65, depthWrite: false, fog: false }));
    const w = 180 + rand() * 200;
    sp.scale.set(w, w * 0.34, 1);
    sp.position.set((rand() - 0.5) * 720, 115 + rand() * 125, 60 - rand() * 780);
    scene.add(sp);
    clouds.push(sp);
  }

  // Shared PBR Materials
  const MAT = {
    galvSteel: new MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.38, metalness: 0.65 }),
    darkSteel: new MeshStandardMaterial({ color: 0x4b5359, roughness: 0.45, metalness: 0.6 }),
    concrete: new MeshStandardMaterial({ map: concreteTex, color: 0xd4d7d8, roughness: 0.85, metalness: 0.04 }),
    darkConcrete: new MeshStandardMaterial({ map: concreteTex, color: 0x9fa4a6, roughness: 0.9, metalness: 0.04 }),
    turbineWhite: new MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.32, metalness: 0.15 }),
    turbineStripe: new MeshStandardMaterial({ color: 0xe64d24, roughness: 0.4, metalness: 0.1 }),
    insulator: new MeshStandardMaterial({ color: 0xd9e1e6, roughness: 0.25, metalness: 0.08 }),
    porcelain: new MeshStandardMaterial({ color: 0x7b4c38, roughness: 0.22, metalness: 0.1 }),
    gravel: new MeshStandardMaterial({ map: gravelTex, color: 0x9b9991, roughness: 0.95, metalness: 0.02 }),
    xfTank: new MeshStandardMaterial({ color: 0x67727a, roughness: 0.42, metalness: 0.45 }),
    xfFin: new MeshStandardMaterial({ color: 0x525c63, roughness: 0.48, metalness: 0.5 }),
    wire: new MeshStandardMaterial({ color: 0x2c3238, roughness: 0.35, metalness: 0.6 }),
    serviceWire: new MeshStandardMaterial({ color: 0x1e2226, roughness: 0.65, metalness: 0.15 }),
    wood: new MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.88 }),
    wallWarm: new MeshStandardMaterial({ map: concreteTex, color: 0xf2eadc, roughness: 0.88 }),
    wallOchre: new MeshStandardMaterial({ map: concreteTex, color: 0xead7b7, roughness: 0.88 }),
    wallMint: new MeshStandardMaterial({ map: concreteTex, color: 0xdde7dc, roughness: 0.88 }),
    roofTile: new MeshStandardMaterial({ map: roofTex, roughness: 0.78, metalness: 0.05 }),
    door: new MeshStandardMaterial({ color: 0x593924, roughness: 0.75 }),
    win: new MeshStandardMaterial({ color: 0x243440, emissive: 0xffb347, emissiveIntensity: 0, roughness: 0.15, metalness: 0.4 }),
    winGlow: new SpriteMaterial({ map: winGlowTex, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0, fog: false }),
    beaconRed: new MeshBasicMaterial({ color: 0xff2b1a }),
    lampGlow: new SpriteMaterial({ map: winGlowTex, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0, fog: false })
  };

  // Helper: Build strut cylinder between two points
  function makeStrut(a, b, r) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const g = new CylinderGeometry(r, r, len, 5, 1);
    const q = new Quaternion().setFromUnitVectors(UP, dir.normalize());
    g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, v3(1, 1, 1)));
    return g;
  }

  // Conductor curves + animated energy pulses
  const conductorCurves = [];
  function connectWires(chains, opts = {}) {
    const radius = opts.r || 0.042;
    const sag = opts.sag !== undefined ? opts.sag : 0.03;
    const mat = opts.mat || MAT.wire;
    const pulseScale = opts.pulseScale || 1.0;
    const pulseGroup = opts.group || 'main';
    for (let i = 0; i < chains.length - 1; i++) {
      const A = chains[i];
      const B = chains[i + 1];
      const count = Math.min(A.length, B.length);
      for (let k = 0; k < count; k++) {
        const p1 = A[k];
        const p2 = B[k];
        const dist = p1.distanceTo(p2);
        const mid = p1.clone().add(p2).multiplyScalar(0.5);
        mid.y -= dist * sag * 2;
        const curve = new QuadraticBezierCurve3(p1, mid, p2);
        const tube = new Mesh(new TubeGeometry(curve, Math.max(8, Math.round(dist / 2.6)), radius, 5, false), mat);
        scene.add(tube);
        conductorCurves.push({ curve, len: dist, scale: pulseScale, group: pulseGroup });
      }
    }
  }

  // ------------------------------------------------------------
  // 1. REALISTIC WIND TURBINES + BASE UNIT TRANSFORMERS (Generation)
  // ------------------------------------------------------------
  const turbines = [];
  const beacons = [];
  const turbineCoords = isMobile
    ? [[-44, -6], [42, -22], [-68, -40], [64, 8], [-28, -72], [54, -58]]
    : [[-44, -6], [42, -22], [-68, -40], [64, 8], [-28, -72], [54, -58], [-94, -14], [88, -36], [-96, -64]];

  // Sculpted tapered airfoil blade geometry
  function createAirfoilBladeGeo(length = 21.5) {
    const segs = 10;
    const parts = [];
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const r0 = t0 < 0.15 ? lerp(0.55, 0.88, t0 / 0.15) : lerp(0.88, 0.14, (t0 - 0.15) / 0.85);
      const r1 = t1 < 0.15 ? lerp(0.55, 0.88, t1 / 0.15) : lerp(0.88, 0.14, (t1 - 0.15) / 0.85);
      const segLen = length / segs;
      const g = new CylinderGeometry(r1, r0, segLen + 0.02, 10, 1);
      g.scale(1.0, 1.0, 0.24);
      g.translate(0, (t0 + 0.5 / segs) * length, 0);
      parts.push(g);
    }
    return mergeGeometries(parts);
  }
  const bladeGeo = createAirfoilBladeGeo(21.5);

  const turbineSpurTerminals = []; // Stores { pos: [3], poleZ } for connecting to collector line

  function buildWindTurbine(x, z, phase, connectToCollector) {
    const g = new Group();
    const yBase = terrainHeight(x, z);

    // Reinforced concrete octagonal plinth
    const plinth = new Mesh(new CylinderGeometry(3.2, 3.8, 1.1, 8), MAT.darkConcrete);
    plinth.position.y = 0.45;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    // 3-section tapered steel tubular tower (39m)
    const tower = new Mesh(new CylinderGeometry(0.95, 1.85, 39, 20), MAT.turbineWhite);
    tower.position.y = 20;
    tower.castShadow = true;
    tower.receiveShadow = true;
    g.add(tower);

    // Aviation warning stripe near top
    const stripe = new Mesh(new CylinderGeometry(1.02, 1.08, 2.2, 20), MAT.turbineStripe);
    stripe.position.y = 35.5;
    g.add(stripe);

    // Steel access door at base
    const door = new Mesh(new BoxGeometry(0.85, 2.0, 0.35), MAT.darkSteel);
    door.position.set(0, 1.8, 1.82);
    g.add(door);

    // Aerodynamic nacelle + cooling unit + aviation beacon
    const nacelle = new Mesh(new BoxGeometry(2.7, 2.7, 6.8), MAT.turbineWhite);
    nacelle.position.set(0, 39.6, 1.0);
    nacelle.castShadow = true;
    g.add(nacelle);

    const cooler = new Mesh(new BoxGeometry(2.2, 0.8, 2.6), MAT.darkSteel);
    cooler.position.set(0, 41.1, -0.8);
    g.add(cooler);

    const beacon = new Mesh(new SphereGeometry(0.24, 10, 8), MAT.beaconRed.clone());
    beacon.position.set(0, 41.7, -1.8);
    g.add(beacon);
    beacons.push(beacon);

    // Rotor hub + 3 airfoil blades
    const rotor = new Group();
    rotor.position.set(0, 39.6, 4.65);
    g.add(rotor);

    const spinner = new Mesh(new ConeGeometry(1.45, 3.0, 18), MAT.turbineWhite);
    spinner.rotation.x = Math.PI / 2;
    spinner.position.z = 0.8;
    spinner.castShadow = true;
    rotor.add(spinner);

    for (let i = 0; i < 3; i++) {
      const arm = new Group();
      arm.rotation.z = i * ((Math.PI * 2) / 3);
      const blade = new Mesh(bladeGeo, MAT.turbineWhite);
      blade.rotation.y = 0.16; // aerodynamic pitch
      blade.castShadow = true;
      arm.add(blade);
      rotor.add(arm);
    }

    // Pad-Mounted Unit Transformer (USS kiosk) at turbine base
    const txDir = x < 0 ? 1 : -1;
    const txX = txDir * 4.8;
    const txZ = 2.6;
    const pad = new Mesh(new BoxGeometry(3.2, 0.4, 2.6), MAT.darkConcrete);
    pad.position.set(txX, 0.2, txZ);
    pad.receiveShadow = true;
    g.add(pad);

    const txTank = new Mesh(new BoxGeometry(2.1, 1.8, 1.6), MAT.xfTank);
    txTank.position.set(txX, 1.3, txZ);
    txTank.castShadow = true;
    g.add(txTank);

    const txFins = new Mesh(new BoxGeometry(2.4, 1.3, 1.2), MAT.xfFin);
    txFins.position.set(txX, 1.2, txZ);
    g.add(txFins);

    // 3 Porcelain HV bushings on top of the unit transformer
    const bushingWorldPts = [];
    [-0.55, 0, 0.55].forEach(bx => {
      const bush = new Mesh(new CylinderGeometry(0.08, 0.11, 0.65, 8), MAT.porcelain);
      bush.position.set(txX + bx, 2.5, txZ);
      g.add(bush);
    });

    g.position.set(x, yBase, z);
    // Face prevailing wind slightly
    const yaw = (rand() - 0.5) * 0.35;
    g.rotation.y = yaw;
    scene.add(g);

    g.updateMatrixWorld(true);
    if (connectToCollector) {
      [-0.55, 0, 0.55].forEach(bx => {
        const pt = v3(txX + bx, 2.82, txZ).applyMatrix4(g.matrixWorld);
        bushingWorldPts.push(pt);
      });
      turbineSpurTerminals.push({ pts: bushingWorldPts, x, z });
    }

    turbines.push({ rotor, phase, speed: 0.72 + rand() * 0.28 });
  }

  turbineCoords.forEach(([x, z], idx) => {
    // Connect the main corridor turbines to the HT collector poles
    buildWindTurbine(x, z, idx * 1.3, idx < 6);
  });

  // ------------------------------------------------------------
  // 2. SUBSTATIONS (USS Step-Up @ z=-112, Step-Down @ z=-402)
  // ------------------------------------------------------------
  function buildGantry(z) {
    const g = new Group();
    const h = 13.0;
    [-6.8, 6.8].forEach(x => {
      const pier = new Mesh(new BoxGeometry(1.3, 0.8, 1.3), MAT.darkConcrete);
      pier.position.set(x, 0.4, 0);
      g.add(pier);
      const col = new Mesh(new BoxGeometry(0.65, h, 0.65), MAT.galvSteel);
      col.position.set(x, h / 2, 0);
      col.castShadow = true;
      g.add(col);
    });
    [h, h - 3.3].forEach(y => {
      const beam = new Mesh(new BoxGeometry(14.4, 0.45, 0.45), MAT.galvSteel);
      beam.position.y = y;
      beam.castShadow = true;
      g.add(beam);
    });
    [-3.2, 0, 3.2].forEach(x => {
      const ins = new Mesh(new CylinderGeometry(0.18, 0.22, 2.4, 10), MAT.insulator);
      ins.position.set(x, h - 1.2, 0);
      g.add(ins);
    });
    g.position.set(0, 0, z);
    scene.add(g);
    return [-3.2, 0, 3.2].map(x => v3(x, h - 2.4, z));
  }

  function buildPowerTransformer(x, z) {
    const g = new Group();
    const plinth = new Mesh(new BoxGeometry(8.6, 0.5, 6.6), MAT.darkConcrete);
    plinth.position.y = 0.25;
    plinth.receiveShadow = true;
    g.add(plinth);

    const tank = new Mesh(new BoxGeometry(6.8, 5.6, 4.8), MAT.xfTank);
    tank.position.y = 3.3;
    tank.castShadow = true;
    tank.receiveShadow = true;
    g.add(tank);

    [-1, 1].forEach(side => {
      const fins = new Mesh(new BoxGeometry(1.3, 4.4, 4.2), MAT.xfFin);
      fins.position.set(side * 4.1, 3.2, 0);
      fins.castShadow = true;
      g.add(fins);
    });

    const conservator = new Mesh(new CylinderGeometry(0.85, 0.85, 5.8, 16), MAT.xfTank);
    conservator.rotation.z = Math.PI / 2;
    conservator.position.set(0, 7.2, -1.4);
    conservator.castShadow = true;
    g.add(conservator);

    [-2, 0, 2].forEach(bx => {
      const bush = new Mesh(new CylinderGeometry(0.24, 0.38, 2.8, 12), MAT.porcelain);
      bush.position.set(bx, 7.2, 1.0);
      bush.castShadow = true;
      g.add(bush);
    });

    [[-3.2, 2.5], [3.2, 2.5], [-3.2, -2.5], [3.2, -2.5]].forEach(([px, pz]) => {
      const bollard = new Mesh(new CylinderGeometry(0.14, 0.14, 4.6, 8), MAT.turbineStripe);
      bollard.position.set(px, 2.8, pz);
      g.add(bollard);
    });

    g.position.set(x, 0, z);
    scene.add(g);
    return [-2, 0, 2].map(bx => v3(x + bx, 8.6, z + 1.0));
  }

  function buildSubstation(z) {
    // Gravel yard + concrete curb
    const curb = new Mesh(new BoxGeometry(48, 0.35, 44), MAT.darkConcrete);
    curb.position.set(0, 0.17, z);
    curb.receiveShadow = true;
    scene.add(curb);

    const yard = new Mesh(new BoxGeometry(46.4, 0.45, 42.4), MAT.gravel);
    yard.position.set(0, 0.25, z);
    yard.receiveShadow = true;
    scene.add(yard);

    const gA = buildGantry(z + 14);
    const gB = buildGantry(z - 14);
    const t1 = buildPowerTransformer(-11.5, z + 2);
    const t2 = buildPowerTransformer(11.5, z - 2);

    connectWires([t1, gA], { r: 0.042, sag: 0.02 });
    connectWires([t2, gB], { r: 0.042, sag: 0.02 });

    // Small substation control room on right side
    const ctrl = new Group();
    const room = new Mesh(new BoxGeometry(7.5, 4.2, 9.0), MAT.wallWarm);
    room.position.y = 2.1;
    room.castShadow = true;
    room.receiveShadow = true;
    ctrl.add(room);
    const parapet = new Mesh(new BoxGeometry(8.0, 0.6, 9.5), MAT.darkConcrete);
    parapet.position.y = 4.4;
    ctrl.add(parapet);
    const cDoor = new Mesh(new BoxGeometry(0.2, 2.4, 1.4), MAT.door);
    cDoor.position.set(-3.8, 1.2, 1.8);
    ctrl.add(cDoor);
    const cWin = new Mesh(new BoxGeometry(0.2, 1.3, 1.8), MAT.win);
    cWin.position.set(-3.8, 2.4, -1.6);
    ctrl.add(cWin);
    ctrl.position.set(17.5, 0.45, z + 8);
    scene.add(ctrl);

    // Perimeter fence posts + rails
    for (let fx = -22; fx <= 22; fx += 4.4) {
      [z + 20.6, z - 20.6].forEach(fz => {
        const post = new Mesh(new CylinderGeometry(0.11, 0.11, 2.6, 6), MAT.galvSteel);
        post.position.set(fx, 1.5, fz);
        scene.add(post);
      });
    }
    [z + 20.6, z - 20.6].forEach(fz => {
      const rail = new Mesh(new BoxGeometry(44.4, 0.08, 0.08), MAT.galvSteel);
      rail.position.set(0, 2.4, fz);
      scene.add(rail);
    });

    return { gA, gB };
  }

  // ------------------------------------------------------------
  // 3. HIGH-VOLTAGE LATTICE TRANSMISSION TOWERS
  // ------------------------------------------------------------
  const towerH = 46;
  const armWidths = [9.6, 8.3, 6.5];
  const armHeights = [0.62, 0.77, 0.91].map(f => f * towerH);

  const towerGeom = (() => {
    const halfWidth = y => (y <= towerH * 0.8 ? lerp(4.6, 1.2, y / (towerH * 0.8)) : 1.2);
    const levels = [];
    for (let i = 0; i <= 10; i++) levels.push(towerH * 0.8 * (i / 10));
    levels.push(towerH * 0.93);
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    const pt = (lvl, c) => v3(c[0] * halfWidth(levels[lvl]), levels[lvl], c[1] * halfWidth(levels[lvl]));
    const steelParts = [];
    const insParts = [];

    for (let i = 0; i < levels.length; i++) {
      for (let k = 0; k < 4; k++) {
        const c1 = corners[k];
        const c2 = corners[(k + 1) % 4];
        steelParts.push(makeStrut(pt(i, c1), pt(i, c2), 0.1));
        if (i < levels.length - 1) {
          steelParts.push(makeStrut(pt(i, c1), pt(i + 1, c1), 0.22));
          steelParts.push(makeStrut(pt(i, c1), pt(i + 1, c2), 0.09));
          steelParts.push(makeStrut(pt(i, c2), pt(i + 1, c1), 0.09));
        }
      }
    }
    // Concrete pier footings
    corners.forEach(c => {
      const pier = new BoxGeometry(1.2, 1.2, 1.2);
      pier.translate(c[0] * 4.6, 0.5, c[1] * 4.6);
      steelParts.push(pier);
    });
    // Earth peak
    steelParts.push(makeStrut(v3(0, towerH * 0.93, 0), v3(0, towerH, 0), 0.14));

    // Cross-arms & suspension insulator strings
    armHeights.forEach((y, idx) => {
      [-1, 1].forEach(side => {
        const bw = halfWidth(y);
        const aw = armWidths[idx];
        steelParts.push(makeStrut(v3(side * bw, y, 0), v3(side * aw, y, 0), 0.14));
        steelParts.push(makeStrut(v3(side * bw, y + 2.2, 0), v3(side * aw, y, 0), 0.1));
        steelParts.push(makeStrut(v3(side * bw * 0.6, y + 2.2, 0), v3(side * bw, y, 0), 0.09));
        insParts.push(makeStrut(v3(side * aw, y, 0), v3(side * aw, y - 2.35, 0), 0.23));
      });
    });

    return { steel: mergeGeometries(steelParts), ins: mergeGeometries(insParts) };
  })();

  function buildTower(z) {
    const g = new Group();
    const steelMesh = new Mesh(towerGeom.steel, MAT.galvSteel);
    steelMesh.castShadow = true;
    const insMesh = new Mesh(towerGeom.ins, MAT.insulator);
    g.add(steelMesh, insMesh);
    g.position.set(0, 0, z);
    scene.add(g);

    const pts = [];
    [-1, 1].forEach(side => armHeights.forEach((y, idx) => pts.push(v3(side * armWidths[idx], y - 2.35, z))));
    return pts;
  }

  // ------------------------------------------------------------
  // 4. SPUN-CONCRETE DISTRIBUTION POLES + DTR + STREET LIGHTS
  // ------------------------------------------------------------
  const streetLampGlows = [];
  const streetLights = [];

  function buildPole(z, hasDTR = false, xOffset = 0, hasStreetLight = false) {
    const g = new Group();
    const poleH = 11.2;
    const pole = new Mesh(new CylinderGeometry(0.16, 0.28, poleH, 12), MAT.concrete);
    pole.position.y = poleH / 2;
    pole.castShadow = true;
    g.add(pole);

    const crossArm = new Mesh(new BoxGeometry(5.6, 0.18, 0.22), MAT.galvSteel);
    crossArm.position.y = poleH - 0.45;
    crossArm.castShadow = true;
    g.add(crossArm);

    [-2.2, 0, 2.2].forEach(px => {
      const ins = new Mesh(new CylinderGeometry(0.09, 0.13, 0.72, 8), MAT.porcelain);
      ins.position.set(px, poleH - 0.05, 0);
      g.add(ins);
    });

    if (hasDTR) {
      // Pole-mounted Distribution Transformer (DTR)
      const bracket = new Mesh(new BoxGeometry(1.9, 0.14, 0.5), MAT.galvSteel);
      bracket.position.set(1.0, poleH - 3.6, 0);
      g.add(bracket);
      const dtr = new Mesh(new BoxGeometry(1.2, 1.5, 0.95), MAT.xfTank);
      dtr.position.set(1.1, poleH - 2.8, 0);
      dtr.castShadow = true;
      g.add(dtr);
      const fins = new Mesh(new BoxGeometry(1.4, 1.15, 0.7), MAT.xfFin);
      fins.position.set(1.1, poleH - 2.8, 0);
      g.add(fins);
    }

    if (hasStreetLight) {
      const arm = new Mesh(new BoxGeometry(1.8, 0.08, 0.08), MAT.galvSteel);
      arm.position.set(-1.1, 7.6, 0);
      g.add(arm);
      const lamp = new Mesh(new BoxGeometry(0.55, 0.16, 0.28), MAT.darkSteel);
      lamp.position.set(-1.9, 7.55, 0);
      g.add(lamp);
      const glow = new Sprite(MAT.lampGlow);
      glow.scale.set(7.5, 7.5, 1);
      glow.position.set(-1.9, 7.2, 0);
      g.add(glow);
      streetLampGlows.push(glow);
    }

    const yGround = terrainHeight(xOffset, z);
    g.position.set(xOffset, yGround, z);
    scene.add(g);
    return [-2.2, 0, 2.2].map(px => v3(xOffset + px, yGround + poleH + 0.3, z));
  }

  // ------------------------------------------------------------
  // 5. REALISTIC VILLAGE HOUSES (ALL CONNECTED TO POWER!)
  // ------------------------------------------------------------
  const houseWalls = [MAT.wallWarm, MAT.wallOchre, MAT.wallMint];

  function buildHouse(x, z, scale = 1, rotY = 0, wallIdx = 0, isMain = false) {
    const g = new Group();
    const yGround = terrainHeight(x, z);

    // Concrete foundation plinth
    const plinth = new Mesh(new BoxGeometry(10.8, 0.6, 12.8), MAT.darkConcrete);
    plinth.position.y = 0.3;
    plinth.receiveShadow = true;
    g.add(plinth);

    // Main masonry body
    const body = new Mesh(new BoxGeometry(10, 5.6, 12), houseWalls[wallIdx % houseWalls.length]);
    body.position.y = 3.1;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Pitched terracotta roof with overhanging eaves
    const roof = new Mesh(new ConeGeometry(8.8, 3.6, 4), MAT.roofTile);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 7.7;
    roof.castShadow = true;
    g.add(roof);

    // Covered front porch / verandah with concrete pillars
    const porchRoof = new Mesh(new BoxGeometry(6.4, 0.28, 2.4), MAT.concrete);
    porchRoof.position.set(0, 3.7, 7.1);
    porchRoof.castShadow = true;
    g.add(porchRoof);
    [-2.7, 2.7].forEach(px => {
      const col = new Mesh(new CylinderGeometry(0.18, 0.2, 3.4, 10), MAT.concrete);
      col.position.set(px, 2.0, 8.0);
      col.castShadow = true;
      g.add(col);
    });

    // Front door
    const door = new Mesh(new BoxGeometry(1.7, 3.0, 0.22), MAT.door);
    door.position.set(0, 1.8, 6.06);
    g.add(door);

    // Windows + warm interior glow sprites
    [
      [-3.1, 3.5, 6.06, false],
      [3.1, 3.5, 6.06, false],
      [5.06, 3.4, -1.2, true],
      [-5.06, 3.4, -1.2, true]
    ].forEach(([wx, wy, wz, side]) => {
      const frame = new Mesh(new BoxGeometry(2.1, 1.85, 0.16), MAT.darkConcrete);
      frame.position.set(wx, wy, wz);
      if (side) frame.rotation.y = Math.PI / 2;
      g.add(frame);

      const pane = new Mesh(new PlaneGeometry(1.75, 1.5), MAT.win);
      pane.position.set(wx + (side ? (wx > 0 ? 0.09 : -0.09) : 0), wy, wz + (side ? 0 : 0.09));
      if (side) pane.rotation.y = Math.PI / 2 * (wx > 0 ? 1 : -1);
      g.add(pane);

      const glow = new Sprite(MAT.winGlow);
      glow.scale.set(7.2, 7.2, 1);
      glow.position.set(wx + (side ? (wx > 0 ? 0.6 : -0.6) : 0), wy, wz + (side ? 0 : 0.6));
      g.add(glow);
    });

    // Rooftop service-drop mast & shackle insulators (for LT connection!)
    const mast = new Mesh(new CylinderGeometry(0.08, 0.09, 2.1, 8), MAT.galvSteel);
    mast.position.set(0, 6.7, 5.4);
    g.add(mast);

    const mastBar = new Mesh(new BoxGeometry(1.3, 0.1, 0.1), MAT.galvSteel);
    mastBar.position.set(0, 7.6, 5.4);
    g.add(mastBar);

    g.scale.setScalar(scale);
    g.rotation.y = rotY;
    g.position.set(x, yGround, z);
    scene.add(g);
    g.updateMatrixWorld(true);

    if (isMain) {
      villageKeyLight.position.set(x, yGround + 6, z + 10 * scale);
    }

    // Compute exact world positions of the 3 rooftop service-drop terminals
    return [-0.48, 0, 0.48].map(tx => v3(tx, 7.65, 5.4).applyMatrix4(g.matrixWorld));
  }

  // ------------------------------------------------------------
  // 6. ORGANIC MULTI-CLUSTER VEGETATION (Neem / Acacia trees)
  // ------------------------------------------------------------
  {
    const count = isMobile ? 95 : 180;
    const crownGeo = new SphereGeometry(1, 10, 8);
    const trunkGeo = new CylinderGeometry(0.16, 0.28, 1, 7);
    const crowns = new InstancedMesh(crownGeo, new MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 }), count * 2);
    const trunks = new InstancedMesh(trunkGeo, MAT.wood, count);
    crowns.castShadow = true;
    crowns.receiveShadow = true;
    trunks.castShadow = true;

    const m4 = new Matrix4();
    const col = new Color();
    let placed = 0;
    while (placed < count) {
      const tx = (rand() < 0.5 ? -1 : 1) * (16 + rand() * 210);
      const tz = 65 - rand() * 730;
      if (Math.abs(tx) < 32 && ((tz < -80 && tz > -145) || (tz < -370 && tz > -435))) continue;
      if (Math.abs(tx) < 25 && tz < -550) continue;
      if (Math.abs(tx + 8) < 7 && tz < -415) continue;

      const ty = terrainHeight(tx, tz);
      const s = 1.9 + rand() * 2.4;
      const trunkH = 2.0 + rand() * 1.2;

      m4.compose(v3(tx, ty + trunkH * 0.5, tz), new Quaternion(), v3(1, trunkH, 1));
      trunks.setMatrixAt(placed, m4);

      // Primary canopy cluster
      m4.compose(v3(tx, ty + trunkH + s * 0.55, tz), new Quaternion(), v3(s * 1.15, s * 0.85, s * 1.15));
      crowns.setMatrixAt(placed * 2, m4);
      col.setHSL(0.24 + rand() * 0.08, 0.34 + rand() * 0.1, 0.21 + rand() * 0.11);
      crowns.setColorAt(placed * 2, col);

      // Secondary offset canopy cluster for organic silhouette
      m4.compose(
        v3(tx + (rand() - 0.5) * s * 0.8, ty + trunkH + s * 0.35, tz + (rand() - 0.5) * s * 0.8),
        new Quaternion(),
        v3(s * 0.85, s * 0.7, s * 0.85)
      );
      crowns.setMatrixAt(placed * 2 + 1, m4);
      col.setHSL(0.24 + rand() * 0.08, 0.34 + rand() * 0.1, 0.19 + rand() * 0.11);
      crowns.setColorAt(placed * 2 + 1, col);

      placed++;
    }
    scene.add(crowns, trunks);
  }

  // ------------------------------------------------------------
  // 7. ASSEMBLE THE COMPLETE END-TO-END POWER GRID
  // ------------------------------------------------------------
  // Stage 1: Collector poles (z = 30 down to -80) fed by Wind Turbines!
  const collectorPoleZs = [30, 5, -20, -48, -80];
  const collectorPoles = collectorPoleZs.map((z, i) => buildPole(z, i === 2, 0, false));

  // Connect each Wind Turbine's pad-mount transformer to the nearest collector pole!
  turbineSpurTerminals.forEach(spur => {
    let bestPole = collectorPoles[0];
    let bestDist = Infinity;
    collectorPoleZs.forEach((pz, idx) => {
      const d = Math.abs(spur.z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestPole = collectorPoles[idx];
      }
    });
    connectWires([spur.pts, bestPole], { r: 0.036, sag: 0.025, pulseScale: 0.9 });
  });

  // Stage 2 & 4: Step-up USS & Step-down Substation
  const subUp = buildSubstation(-112);
  const subDown = buildSubstation(-402);

  // Stage 3: HV Lattice Transmission Towers
  const towers = [-175, -235, -295, -355].map(buildTower);

  // Stage 5: Distribution Poles with DTRs & Village Street Lights
  const distPoleZs = [-445, -472, -499, -526, -553];
  const distPoles = distPoleZs.map((z, i) => buildPole(z, i === 1 || i === 3, 0, i >= 1));

  // Connect Collector -> USS -> Towers -> Step-down -> Distribution Poles
  connectWires([...collectorPoles, subUp.gA], { r: 0.044, sag: 0.03 });
  connectWires([subUp.gB, ...towers, subDown.gA], { r: 0.075, sag: 0.04, pulseScale: 1.25 });
  connectWires([subDown.gB, ...distPoles], { r: 0.042, sag: 0.03 });

  // Stage 6: Build ALL 6 Village Houses & connect LT service drops to EVERY SINGLE HOUSE!
  const houseSpecs = [
    { x: 0, z: -576, s: 1.0, ry: 0, w: 0, main: true, poleIdx: 4 },
    { x: -24, z: -540, s: 0.82, ry: 0.34, w: 1, main: false, poleIdx: 3 },
    { x: 26, z: -552, s: 0.78, ry: -0.42, w: 2, main: false, poleIdx: 3 },
    { x: -34, z: -582, s: 0.9, ry: 0.25, w: 2, main: false, poleIdx: 4 },
    { x: 34, z: -590, s: 0.82, ry: -0.25, w: 1, main: false, poleIdx: 4 },
    { x: -16, z: -612, s: 0.74, ry: 0.08, w: 0, main: false, poleIdx: 4 }
  ];

  houseSpecs.forEach(h => {
    const terminals = buildHouse(h.x, h.z, h.s, h.ry, h.w, h.main);
    connectWires([distPoles[h.poleIdx], terminals], {
      r: 0.026,
      sag: 0.035,
      mat: MAT.serviceWire,
      pulseScale: 0.85
    });
  });

  // ------------------------------------------------------------
  // 8. ANIMATED CURRENT PULSES ALONG ALL CONDUCTORS
  // ------------------------------------------------------------
  const pulsesPerCurve = 2;
  const totalPulses = conductorCurves.length * pulsesPerCurve;
  const pulsePos = new Float32Array(totalPulses * 3);
  const pulseItems = [];
  conductorCurves.forEach((cObj, idx) => {
    for (let k = 0; k < pulsesPerCurve; k++) {
      pulseItems.push({
        curve: cObj.curve,
        speed: (reduceMotion ? 0 : 19) / Math.max(1, cObj.len),
        offset: k * 0.5 + ((idx * 0.173) % 0.5)
      });
    }
  });
  const pulseGeo = new BufferGeometry();
  pulseGeo.setAttribute('position', new Float32BufferAttribute(pulsePos, 3));
  const pulseMat = new PointsMaterial({
    map: pulseTex,
    size: 3.1,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    color: 0xffe4a0
  });
  const pulsePoints = new Points(pulseGeo, pulseMat);
  pulsePoints.frustumCulled = false;
  scene.add(pulsePoints);

  const tmpVec = v3();
  function updatePulses(t) {
    pulseItems.forEach((item, idx) => {
      item.curve.getPoint((item.offset + t * item.speed) % 1, tmpVec);
      pulsePos[idx * 3] = tmpVec.x;
      pulsePos[idx * 3 + 1] = tmpVec.y;
      pulsePos[idx * 3 + 2] = tmpVec.z;
    });
    pulseGeo.attributes.position.needsUpdate = true;
  }
  updatePulses(0);

  // ------------------------------------------------------------
  // 9. CAMERA FLIGHT PATH + ATMOSPHERE KEYFRAMES
  // ------------------------------------------------------------
  const waypoints = [
    [0, 9, 54, 0, 16, -5],
    [-14, 9, 6, 8, 17, -58],
    [26, 11, -58, 0, 12, -110],
    [36, 15, -96, 0, 7, -112],
    [14, 30, -150, 0, 30, -200],
    [32, 36, -215, 0, 36, -245],
    [-30, 42, -290, 0, 40, -345],
    [32, 26, -345, 0, 10, -395],
    [38, 16, -388, 0, 6, -404],
    [10, 8, -430, 0, 8, -490],
    [8, 6.5, -502, 0, 5.5, -560],
    [18, 11, -545, -2, 6, -578]
  ];
  const camPath = new CatmullRomCurve3(waypoints.map(w => v3(w[0], w[1], w[2])), false, 'centripetal');
  const lookPath = new CatmullRomCurve3(waypoints.map(w => v3(w[3], w[4], w[5])), false, 'centripetal');

  const skyKeyframes = [
    { u: 0.0, top: '#243a6b', hor: '#f5a564', el: 0.08, hemi: 0.9, sun: 1.65, col: '#ffd29e' },
    { u: 0.25, top: '#3574c0', hor: '#c8e4f2', el: 0.42, hemi: 1.15, sun: 2.25, col: '#fff2db' },
    { u: 0.5, top: '#2666b2', hor: '#d8ecf6', el: 0.82, hemi: 1.2, sun: 2.55, col: '#fffaf0' },
    { u: 0.7, top: '#4a6fae', hor: '#f2c07a', el: 0.28, hemi: 1.0, sun: 1.95, col: '#ffd7a0' },
    { u: 0.86, top: '#252968', hor: '#ed7642', el: 0.04, hemi: 0.75, sun: 1.05, col: '#ff9a66' },
    { u: 1.0, top: '#050b20', hor: '#15244d', el: -0.25, hemi: 0.55, sun: 0.28, col: '#6d86c9' }
  ].map(k => ({ ...k, top: new Color(k.top), hor: new Color(k.hor), col: new Color(k.col) }));

  const cTop = new Color();
  const cHor = new Color();
  const cSun = new Color();
  const cWinOff = new Color(0x243440);
  const cWinOn = new Color(0xffcc66);

  let timeOverride = 'auto'; // 'auto' | 'day' | 'sunset' | 'night'
  let loadMode = 'normal';   // 'normal' | 'peak'

  function applyAtmosphere(u, camPos, timeSec) {
    let atmoU = u;
    if (timeOverride === 'day') atmoU = 0.48;
    else if (timeOverride === 'sunset') atmoU = 0.85;
    else if (timeOverride === 'night') atmoU = 1.0;

    let idx = 0;
    while (idx < skyKeyframes.length - 2 && atmoU > skyKeyframes[idx + 1].u) idx++;
    const k0 = skyKeyframes[idx];
    const k1 = skyKeyframes[idx + 1];
    const t = clamp((atmoU - k0.u) / (k1.u - k0.u));

    cTop.copy(k0.top).lerp(k1.top, t);
    cHor.copy(k0.hor).lerp(k1.hor, t);
    cSun.copy(k0.col).lerp(k1.col, t);
    const el = lerp(k0.el, k1.el, t);

    skyMat.uniforms.top.value.copy(cTop);
    skyMat.uniforms.hor.value.copy(cHor);
    scene.fog.color.copy(cHor);

    hemiLight.color.copy(cTop).lerp(cHor, 0.5);
    hemiLight.groundColor.set(0x6a6346).lerp(cHor, 0.25);
    hemiLight.intensity = lerp(k0.hemi, k1.hemi, t);

    sunLight.color.copy(cSun);
    sunLight.intensity = lerp(k0.sun, k1.sun, t);
    sunLight.position.set(camPos.x + 85, 55 + Math.max(el, 0.08) * 140, camPos.z + 45);
    sunLight.target.position.set(camPos.x, 0, camPos.z - 45);
    skyDome.position.copy(camPos);

    const sunPos = v3(camPos.x + 55, Math.max(el, -0.3) * 620 + 10, camPos.z - 900);
    sunDisc.position.copy(sunPos);
    sunDisc.lookAt(camPos);
    sunHalo.position.copy(sunPos);
    sunDisc.material.color.copy(cSun);
    sunHalo.material.color.copy(cSun);

    const sunVis = smoothstep(-0.12, 0.0, el);
    sunDisc.visible = sunHalo.visible = sunVis > 0.01;
    sunHalo.material.opacity = sunVis * 0.78;
    stars.position.copy(camPos);
    stars.material.opacity = smoothstep(0.88, 1.0, atmoU) * 0.9;

    const moonVis = smoothstep(0.76, 0.95, atmoU);
    moonSprite.visible = moonHalo.visible = moonVis > 0.01;
    if (moonSprite.visible) {
      const mPos = v3(camPos.x - 140, 195, camPos.z - 820);
      moonSprite.position.copy(mPos);
      moonHalo.position.copy(mPos);
      moonSprite.material.opacity = moonVis;
      moonHalo.material.opacity = moonVis * 0.7;
    }

    clouds.forEach(cl => {
      cl.material.color.copy(cHor).lerp(new Color(0xffffff), 0.55);
      cl.material.opacity = lerp(0.15, 0.68, 1 - smoothstep(0.82, 1.0, atmoU));
    });

    const loadBoost = loadMode === 'peak' ? 1.45 : 1.0;
    const pulseGrow = smoothstep(0.78, 1.0, u);
    pulseMat.size = lerp(2.8, 4.6, pulseGrow) * (loadMode === 'peak' ? 1.25 : 1.0);

    const lit = Math.max(smoothstep(0.78, 0.96, u), timeOverride === 'night' ? 0.95 : timeOverride === 'sunset' ? 0.45 : 0);
    MAT.win.color.copy(cWinOff).lerp(cWinOn, lit);
    MAT.win.emissiveIntensity = lit * 1.4 * loadBoost;
    MAT.winGlow.opacity = lit * 0.92;
    MAT.lampGlow.opacity = lit * 0.85;
    villageKeyLight.intensity = lit * 380 * loadBoost;

    // Blinking aviation beacons on wind turbines
    const blink = (Math.sin(timeSec * 3.4) > 0.25 ? 1 : 0.15) * (0.35 + 0.65 * Math.max(lit, smoothstep(0.75, 1.0, atmoU)));
    beacons.forEach(b => b.material.color.setRGB(blink, 0.08 * blink, 0.04 * blink));
  }

  // ------------------------------------------------------------
  // 10. INTERACTIVITY: ORBIT / PEEK, HOTSPOTS & HUD CONTROLS
  // ------------------------------------------------------------
  const hotspotsData = [
    {
      u: 0.03,
      pos: v3(-44, 24, -6),
      title: 'Wind Turbine & Unit Transformer',
      spec: '2.1 MW WTG · 33 kV Pad-Mount USS',
      desc: 'Wind energy is generated at the nacelle, stepped up at the base unit transformer, and fed via HT collector lines into the grid.'
    },
    {
      u: 0.25,
      pos: v3(0, 10, -112),
      title: 'Step-Up Substation (USS Yard)',
      spec: '33 kV / 220 kV · Power Transformers & Gantries',
      desc: 'Collector feeders converge at the USS yard where power transformers step up voltage for long-distance transmission.'
    },
    {
      u: 0.46,
      pos: v3(0, 32, -235),
      title: '220 kV Lattice Transmission Tower',
      spec: 'Double-Circuit Steel Lattice · Concrete Footings',
      desc: 'Galvanized steel towers carry bulk high-voltage power across miles of terrain on engineered civil foundations.'
    },
    {
      u: 0.68,
      pos: v3(0, 10, -402),
      title: 'Receiving Step-Down Substation',
      spec: '220 kV / 33 kV / 11 kV · Switchyard',
      desc: 'Bulk transmission voltage is stepped down safely for regional distribution feeders.'
    },
    {
      u: 0.85,
      pos: v3(0, 10, -526),
      title: 'Spun-Concrete Pole & DTR',
      spec: '11 kV / 415 V · APSPDCL Special Class',
      desc: 'Pole-mounted distribution transformers step down voltage to 415V/230V for village feeders and street lighting.'
    },
    {
      u: 0.975,
      pos: v3(0, 6.5, -576),
      title: 'Village Service Drops (All Homes)',
      spec: '415 V / 230 V LT Overhead Connections',
      desc: 'Weatherproof service drops branch from the distribution poles to rooftop masts on every home in the village.'
    }
  ];

  const hotspotLayer = $('#storyHotspots');
  const specBox = $('#storySpec');
  const exploreBtn = $('#btnExplore');
  const timeBtns = $$('[data-time]', storyEl);
  const loadBtn = $('#btnLoad');

  let exploreMode = false;
  let activeHotspot = null;

  // Orbit / Peek state
  let orbitTheta = 0;
  let orbitPhi = 0.25;
  let orbitRadius = 42;
  const orbitTarget = v3(0, 12, -10);
  let peekX = 0;
  let peekY = 0;
  let isDragging = false;
  let lastPX = 0;
  let lastPY = 0;

  function enterExploreMode() {
    if (exploreMode) return;
    exploreMode = true;
    storyEl.classList.add('exploring');
    if (exploreBtn) exploreBtn.textContent = 'Resume Scroll';
    orbitTarget.copy(currentLook);
    const diff = camera.position.clone().sub(orbitTarget);
    orbitRadius = clamp(diff.length(), 14, 140);
    orbitTheta = Math.atan2(diff.x, diff.z);
    orbitPhi = clamp(Math.acos(clamp(diff.y / orbitRadius, -0.95, 0.95)), 0.12, 1.42);
  }

  function exitExploreMode() {
    if (!exploreMode) return;
    exploreMode = false;
    storyEl.classList.remove('exploring');
    if (exploreBtn) exploreBtn.textContent = 'Explore 3D';
  }

  if (exploreBtn) {
    exploreBtn.addEventListener('click', () => {
      if (exploreMode) exitExploreMode();
      else enterExploreMode();
    });
  }

  timeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      timeOverride = btn.dataset.time;
      timeBtns.forEach(b => b.classList.toggle('on', b === btn));
    });
  });

  if (loadBtn) {
    loadBtn.addEventListener('click', () => {
      loadMode = loadMode === 'normal' ? 'peak' : 'normal';
      loadBtn.textContent = loadMode === 'peak' ? 'Load: Peak' : 'Load: Normal';
      loadBtn.classList.toggle('on', loadMode === 'peak');
    });
  }

  // Create hotspot pins
  const pinEls = hotspotsData.map((hs, idx) => {
    if (!hotspotLayer) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hs-pin';
    btn.innerHTML = `<span class="hs-dot"></span><span class="hs-label">${hs.title}</span>`;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      activeHotspot = activeHotspot === idx ? null : idx;
      renderSpecCard();
      if (activeHotspot !== null && !exploreMode) {
        scrollTo({
          top: storyEl.offsetTop + hs.u * (storyEl.offsetHeight - innerHeight),
          behavior: reduceMotion ? 'auto' : 'smooth'
        });
      }
    });
    hotspotLayer.appendChild(btn);
    return btn;
  });

  function renderSpecCard() {
    if (!specBox) return;
    if (activeHotspot === null) {
      specBox.hidden = true;
      return;
    }
    const hs = hotspotsData[activeHotspot];
    specBox.hidden = false;
    specBox.innerHTML = `
      <button type="button" class="hs-close" aria-label="Close details">&times;</button>
      <div class="hs-kicker">${hs.spec}</div>
      <strong>${hs.title}</strong>
      <p>${hs.desc}</p>
    `;
    specBox.querySelector('.hs-close').addEventListener('click', () => {
      activeHotspot = null;
      renderSpecCard();
    });
  }

  // Pointer drag for peek (scroll mode) or full 360 orbit (explore mode)
  canvas.addEventListener('pointerdown', e => {
    isDragging = true;
    lastPX = e.clientX;
    lastPY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!isDragging) return;
    const dx = e.clientX - lastPX;
    const dy = e.clientY - lastPY;
    lastPX = e.clientX;
    lastPY = e.clientY;
    if (exploreMode) {
      orbitTheta -= dx * 0.0065;
      orbitPhi = clamp(orbitPhi - dy * 0.0055, 0.1, 1.44);
    } else {
      peekX = clamp(peekX - dx * 0.035, -14, 14);
      peekY = clamp(peekY + dy * 0.025, -6, 10);
    }
  });
  const endDrag = () => { isDragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', e => {
    if (!exploreMode) return;
    e.preventDefault();
    orbitRadius = clamp(orbitRadius + e.deltaY * 0.04, 12, 145);
  }, { passive: false });

  // Mouse parallax
  let mx = 0;
  let my = 0;
  let smx = 0;
  let smy = 0;
  addEventListener('pointermove', e => {
    mx = e.clientX / innerWidth - 0.5;
    my = e.clientY / innerHeight - 0.5;
  }, { passive: true });

  // Resize handler
  function onResize() {
    const pin = storyEl.querySelector('.pin');
    const w = pin.clientWidth;
    const h = pin.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 72 : w / h < 1.2 ? 62 : 54;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', onResize);
  onResize();

  // Animation loop
  let u = getScrollU();
  let lastNow = performance.now();
  let elapsed = 0;
  let isVisible = true;
  const currentPos = v3();
  const currentLook = v3();
  const projVec = v3();

  new IntersectionObserver(entries => {
    isVisible = entries[0].isIntersecting;
  }, { rootMargin: '120px' }).observe(storyEl);

  function updateHotspotPins(curU) {
    if (!hotspotLayer) return;
    const w = hotspotLayer.clientWidth;
    const h = hotspotLayer.clientHeight;
    hotspotsData.forEach((hs, idx) => {
      const btn = pinEls[idx];
      if (!btn) return;
      const distU = Math.abs(curU - hs.u);
      const near = exploreMode || distU < 0.14;
      projVec.copy(hs.pos).project(camera);
      const visible = near && projVec.z > -1 && projVec.z < 1;
      if (!visible) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        return;
      }
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;
      btn.style.opacity = '1';
      btn.style.pointerEvents = 'auto';
      btn.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`;
      btn.classList.toggle('active', activeHotspot === idx);
    });
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!isVisible) {
      lastNow = now;
      return;
    }
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    const speedMult = loadMode === 'peak' ? 1.85 : 1.0;
    elapsed += dt * speedMult;

    u += (getScrollU() - u) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 4.5)));
    smx += (mx - smx) * 0.05;
    smy += (my - smy) * 0.05;

    if (!isDragging && !exploreMode) {
      peekX *= Math.exp(-dt * 2.5);
      peekY *= Math.exp(-dt * 2.5);
    }

    if (exploreMode) {
      camera.position.set(
        orbitTarget.x + orbitRadius * Math.sin(orbitPhi) * Math.sin(orbitTheta),
        orbitTarget.y + orbitRadius * Math.cos(orbitPhi),
        orbitTarget.z + orbitRadius * Math.sin(orbitPhi) * Math.cos(orbitTheta)
      );
      camera.lookAt(orbitTarget);
    } else {
      camPath.getPoint(u, currentPos);
      lookPath.getPoint(u, currentLook);
      currentPos.x += smx * 2.8 + peekX;
      currentPos.y += -smy * 1.4 + peekY + (reduceMotion ? 0 : Math.sin(elapsed * 0.6) * 0.1);
      camera.position.copy(currentPos);
      camera.lookAt(currentLook);
    }

    applyAtmosphere(u, camera.position, now / 1000);

    if (!reduceMotion) {
      turbines.forEach(t => {
        t.rotor.rotation.z = -(elapsed * t.speed + t.phase);
      });
      updatePulses(elapsed);
      clouds.forEach((cl, idx) => {
        cl.position.x += dt * (2 + (idx % 3)) * 0.55;
        if (cl.position.x > 360) cl.position.x = -360;
      });
    }

    renderer.render(scene, camera);
    updateCards(u);
    updateHotspotPins(u);
  }

  requestAnimationFrame(frame);
  updateCards(getScrollU());
  window.__story = {
    setU: val => { u = clamp(val); },
    explore: on => (on ? enterExploreMode() : exitExploreMode())
  };
})();
