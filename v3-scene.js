(() => {
  'use strict';
  const T = window.__T;
  if (!T) return;

  const {
    WebGLRenderer, Scene, PerspectiveCamera, Fog,
    HemisphereLight, DirectionalLight, PointLight,
    PlaneGeometry, CylinderGeometry, BoxGeometry, SphereGeometry, CircleGeometry, ConeGeometry, TubeGeometry,
    QuadraticBezierCurve3, BufferGeometry, Float32BufferAttribute, mergeGeometries,
    Mesh, InstancedMesh, Group, Sprite, Points, CanvasTexture,
    MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, SpriteMaterial, PointsMaterial,
    Color, Vector3, Quaternion, Matrix4, AdditiveBlending, BackSide,
    SRGBColorSpace, RepeatWrapping, EquirectangularReflectionMapping, ACESFilmicToneMapping, PCFShadowMap
  } = T;

  const canvas = document.getElementById('v3gl');
  const stageWrap = document.getElementById('v3Stage');
  if (!canvas || !stageWrap) return;

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };
  const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
  const UP = v3(0, 1, 0);

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    stageWrap.classList.add('nogl');
    return;
  }

  const isMobile = innerWidth < 760;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  let seed = 4207;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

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

  function makeNoiseTex(baseHex, speckA, speckB, rx, ry, size = 256) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = rand() < 0.5 ? speckA : speckB;
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2.5, 1 + rand() * 2.5);
    }
    const tex = new CanvasTexture(c);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  function makeEnvMap() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#3768ab');
    g.addColorStop(0.45, '#bad8eb');
    g.addColorStop(0.54, '#d9c4a6');
    g.addColorStop(1, '#2b3224');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    const tex = new CanvasTexture(c);
    tex.mapping = EquirectangularReflectionMapping;
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }

  const pulseTex = makeRadialTex([
    [0, 'rgba(255,255,255,1)'],
    [0.2, 'rgba(255,215,100,0.95)'],
    [0.52, 'rgba(240,90,40,0.4)'],
    [1, 'rgba(240,90,40,0)']
  ]);
  const glowTex = makeRadialTex([
    [0, 'rgba(255,220,135,0.92)'],
    [0.48, 'rgba(255,180,80,0.3)'],
    [1, 'rgba(255,150,40,0)']
  ]);

  const terrainTex = makeNoiseTex('#ffffff', 'rgba(0,0,0,0.08)', 'rgba(255,255,255,0.07)', 42, 42);
  const asphaltTex = makeNoiseTex('#383c42', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.14)', 2, 28);
  const gravelTex = makeNoiseTex('#95938c', 'rgba(255,255,255,0.15)', 'rgba(30,30,30,0.16)', 12, 12);
  const concreteTex = makeNoiseTex('#cfd3d6', 'rgba(0,0,0,0.07)', 'rgba(255,255,255,0.08)', 2, 4);

  const scene = new Scene();
  scene.fog = new Fog(0x162436, 95, 520);
  scene.environment = makeEnvMap();

  const camera = new PerspectiveCamera(50, 1, 0.5, 2200);
  const hemiLight = new HemisphereLight(0xbfdfff, 0x6f684e, 1.0);
  scene.add(hemiLight);

  const sunLight = new DirectionalLight(0xffffff, 1.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.height = isMobile ? 1024 : 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 380;
  sunLight.shadow.camera.left = -105;
  sunLight.shadow.camera.right = 105;
  sunLight.shadow.camera.top = 105;
  sunLight.shadow.camera.bottom = -105;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight, sunLight.target);

  const villageLight = new PointLight(0xffb86c, 0, 110, 1.7);
  scene.add(villageLight);

  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { top: { value: new Color('#0e1c36') }, hor: { value: new Color('#284b73') } },
    vertexShader: 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `
      uniform vec3 top; uniform vec3 hor; varying vec3 vD;
      void main(){
        float h = normalize(vD).y;
        vec3 col = mix(hor, top, smoothstep(0.0, 0.55, h));
        col = mix(col, hor * 0.8, smoothstep(0.0, -0.2, h));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  const skyDome = new Mesh(new SphereGeometry(1300, 24, 16), skyMat);
  skyDome.renderOrder = -3;
  scene.add(skyDome);

  const terrainHeight = (x, z) => {
    const hills =
      Math.sin(x * 0.022 + 1.1) * Math.cos(z * 0.018) * 6.8 +
      Math.sin(x * 0.05 + z * 0.03) * 2.8;
    return hills * smoothstep(16, 56, Math.abs(x));
  };

  // Terrain
  {
    const geo = new PlaneGeometry(1200, 1300, 130, 140);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -240);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const tmp = new Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y);
      const elev = clamp((y + 4) / 14);
      const corr = smoothstep(9, 46, Math.abs(x));
      const r = lerp(0.54, lerp(0.42, 0.28, elev), corr);
      const g = lerp(0.37, lerp(0.44, 0.41, elev), corr);
      const b = lerp(0.24, lerp(0.26, 0.21, elev), corr);
      tmp.setRGB(r, g, b, SRGBColorSpace);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const terrain = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, map: terrainTex, roughness: 0.92 }));
    terrain.receiveShadow = true;
    scene.add(terrain);
  }

  // Village Road
  {
    const road = new Mesh(new PlaneGeometry(6, 220), new MeshStandardMaterial({ map: asphaltTex, roughness: 0.85 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(-8, 0.07, -515);
    road.receiveShadow = true;
    scene.add(road);
    for (let z = -420; z >= -615; z -= 9) {
      const dash = new Mesh(new PlaneGeometry(0.16, 4.0), new MeshBasicMaterial({ color: 0xeae4d3 }));
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(-8, 0.09, z);
      scene.add(dash);
    }
  }

  const MAT = {
    galvSteel: new MeshStandardMaterial({ color: 0x9aa4aa, roughness: 0.36, metalness: 0.68 }),
    darkSteel: new MeshStandardMaterial({ color: 0x454d54, roughness: 0.45, metalness: 0.6 }),
    concrete: new MeshStandardMaterial({ map: concreteTex, color: 0xd4d7d8, roughness: 0.85 }),
    darkConcrete: new MeshStandardMaterial({ map: concreteTex, color: 0x9fa4a6, roughness: 0.9 }),
    turbineWhite: new MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.32, metalness: 0.14 }),
    accentOrange: new MeshStandardMaterial({ color: 0xf05a28, roughness: 0.4, metalness: 0.1 }),
    insulator: new MeshStandardMaterial({ color: 0xdbe3e8, roughness: 0.24, metalness: 0.1 }),
    porcelain: new MeshStandardMaterial({ color: 0x7b4c38, roughness: 0.22, metalness: 0.1 }),
    gravel: new MeshStandardMaterial({ map: gravelTex, color: 0x9b9991, roughness: 0.95 }),
    xfTank: new MeshStandardMaterial({ color: 0x67727a, roughness: 0.42, metalness: 0.45 }),
    xfFin: new MeshStandardMaterial({ color: 0x525c63, roughness: 0.48, metalness: 0.5 }),
    wire: new MeshStandardMaterial({ color: 0x2a3036, roughness: 0.35, metalness: 0.6 }),
    serviceWire: new MeshStandardMaterial({ color: 0x1e2226, roughness: 0.65, metalness: 0.15 }),
    wood: new MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.88 }),
    wall: new MeshStandardMaterial({ map: concreteTex, color: 0xf2eadc, roughness: 0.88 }),
    roof: new MeshStandardMaterial({ color: 0xa6492d, roughness: 0.78 }),
    door: new MeshStandardMaterial({ color: 0x593924, roughness: 0.75 }),
    win: new MeshStandardMaterial({ color: 0x243440, emissive: 0xffb347, emissiveIntensity: 0, roughness: 0.15, metalness: 0.4 }),
    winGlow: new SpriteMaterial({ map: glowTex, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0, fog: false })
  };

  function makeStrut(a, b, r) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const g = new CylinderGeometry(r, r, len, 5, 1);
    const q = new Quaternion().setFromUnitVectors(UP, dir.normalize());
    g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, v3(1, 1, 1)));
    return g;
  }

  const conductorCurves = [];
  function connectWires(chains, opts = {}) {
    const r = opts.r || 0.042;
    const sag = opts.sag !== undefined ? opts.sag : 0.03;
    const mat = opts.mat || MAT.wire;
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
        scene.add(new Mesh(new TubeGeometry(curve, Math.max(8, Math.round(dist / 2.8)), r, 5, false), mat));
        conductorCurves.push({ curve, len: dist });
      }
    }
  }

  // Wind turbines + Pad-mount unit transformers -> Collector spurs
  const turbines = [];
  const spurTerminals = [];
  function createBladeGeo(len = 21) {
    const segs = 9;
    const parts = [];
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const r0 = t0 < 0.15 ? lerp(0.55, 0.86, t0 / 0.15) : lerp(0.86, 0.14, (t0 - 0.15) / 0.85);
      const r1 = t1 < 0.15 ? lerp(0.55, 0.86, t1 / 0.15) : lerp(0.86, 0.14, (t1 - 0.15) / 0.85);
      const g = new CylinderGeometry(r1, r0, len / segs + 0.02, 10, 1);
      g.scale(1, 1, 0.24);
      g.translate(0, (t0 + 0.5 / segs) * len, 0);
      parts.push(g);
    }
    return mergeGeometries(parts);
  }
  const bladeGeo = createBladeGeo(21);

  function buildTurbine(x, z, phase, connect) {
    const g = new Group();
    const yb = terrainHeight(x, z);
    const plinth = new Mesh(new CylinderGeometry(3.2, 3.8, 1.0, 8), MAT.darkConcrete);
    plinth.position.y = 0.45;
    plinth.receiveShadow = true;
    g.add(plinth);

    const tower = new Mesh(new CylinderGeometry(0.95, 1.85, 38, 18), MAT.turbineWhite);
    tower.position.y = 19.5;
    tower.castShadow = true;
    g.add(tower);

    const stripe = new Mesh(new CylinderGeometry(1.02, 1.08, 2.0, 18), MAT.accentOrange);
    stripe.position.y = 34.5;
    g.add(stripe);

    const nacelle = new Mesh(new BoxGeometry(2.6, 2.6, 6.6), MAT.turbineWhite);
    nacelle.position.set(0, 38.8, 1.0);
    nacelle.castShadow = true;
    g.add(nacelle);

    const rotor = new Group();
    rotor.position.set(0, 38.8, 4.5);
    g.add(rotor);
    const spinner = new Mesh(new ConeGeometry(1.4, 2.8, 16), MAT.turbineWhite);
    spinner.rotation.x = Math.PI / 2;
    spinner.position.z = 0.8;
    rotor.add(spinner);

    for (let i = 0; i < 3; i++) {
      const arm = new Group();
      arm.rotation.z = i * ((Math.PI * 2) / 3);
      const blade = new Mesh(bladeGeo, MAT.turbineWhite);
      blade.rotation.y = 0.16;
      blade.castShadow = true;
      arm.add(blade);
      rotor.add(arm);
    }

    const txX = (x < 0 ? 1 : -1) * 4.6;
    const txZ = 2.4;
    const tx = new Mesh(new BoxGeometry(2.0, 1.7, 1.5), MAT.xfTank);
    tx.position.set(txX, 1.1, txZ);
    tx.castShadow = true;
    g.add(tx);
    [-0.5, 0, 0.5].forEach(bx => {
      const bush = new Mesh(new CylinderGeometry(0.08, 0.1, 0.6, 8), MAT.porcelain);
      bush.position.set(txX + bx, 2.25, txZ);
      g.add(bush);
    });

    g.position.set(x, yb, z);
    g.rotation.y = (rand() - 0.5) * 0.35;
    scene.add(g);
    g.updateMatrixWorld(true);

    if (connect) {
      spurTerminals.push({
        z,
        pts: [-0.5, 0, 0.5].map(bx => v3(txX + bx, 2.55, txZ).applyMatrix4(g.matrixWorld))
      });
    }
    turbines.push({ rotor, phase, speed: 0.72 + rand() * 0.28 });
  }

  [[-42, -6], [40, -22], [-66, -40], [62, 8], [-28, -72], [52, -58], [-90, -14], [84, -36]]
    .forEach(([x, z], i) => buildTurbine(x, z, i * 1.2, i < 6));

  function buildGantry(z) {
    const g = new Group();
    const h = 12.8;
    [-6.6, 6.6].forEach(x => {
      const col = new Mesh(new BoxGeometry(0.65, h, 0.65), MAT.galvSteel);
      col.position.set(x, h / 2, 0);
      col.castShadow = true;
      g.add(col);
    });
    [h, h - 3.2].forEach(y => {
      const beam = new Mesh(new BoxGeometry(14, 0.45, 0.45), MAT.galvSteel);
      beam.position.y = y;
      g.add(beam);
    });
    [-3.2, 0, 3.2].forEach(x => {
      const ins = new Mesh(new CylinderGeometry(0.18, 0.22, 2.3, 10), MAT.insulator);
      ins.position.set(x, h - 1.2, 0);
      g.add(ins);
    });
    g.position.set(0, 0, z);
    scene.add(g);
    return [-3.2, 0, 3.2].map(x => v3(x, h - 2.35, z));
  }

  function buildTransformer(x, z) {
    const g = new Group();
    const tank = new Mesh(new BoxGeometry(6.8, 5.5, 4.8), MAT.xfTank);
    tank.position.y = 3.2;
    tank.castShadow = true;
    g.add(tank);
    [-1, 1].forEach(s => {
      const fin = new Mesh(new BoxGeometry(1.2, 4.4, 4.2), MAT.xfFin);
      fin.position.set(s * 4.0, 3.1, 0);
      g.add(fin);
    });
    const cons = new Mesh(new CylinderGeometry(0.85, 0.85, 5.6, 14), MAT.xfTank);
    cons.rotation.z = Math.PI / 2;
    cons.position.set(0, 7.0, -1.4);
    g.add(cons);
    [-2, 0, 2].forEach(bx => {
      const bush = new Mesh(new CylinderGeometry(0.24, 0.36, 2.7, 10), MAT.porcelain);
      bush.position.set(bx, 7.0, 1.0);
      g.add(bush);
    });
    g.position.set(x, 0, z);
    scene.add(g);
    return [-2, 0, 2].map(bx => v3(x + bx, 8.35, z + 1.0));
  }

  function buildSubstation(z) {
    const yard = new Mesh(new BoxGeometry(46, 0.45, 42), MAT.gravel);
    yard.position.set(0, 0.22, z);
    yard.receiveShadow = true;
    scene.add(yard);
    const gA = buildGantry(z + 14);
    const gB = buildGantry(z - 14);
    connectWires([buildTransformer(-11.5, z + 2), gA], { r: 0.04, sag: 0.02 });
    connectWires([buildTransformer(11.5, z - 2), gB], { r: 0.04, sag: 0.02 });
    return { gA, gB };
  }

  // Lattice Tower
  const tH = 46;
  const armW = [9.5, 8.2, 6.4];
  const armY = [0.62, 0.77, 0.91].map(f => f * tH);
  const towerGeo = (() => {
    const hw = y => (y <= tH * 0.8 ? lerp(4.6, 1.2, y / (tH * 0.8)) : 1.2);
    const lvls = [];
    for (let i = 0; i <= 10; i++) lvls.push(tH * 0.8 * (i / 10));
    lvls.push(tH * 0.93);
    const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    const pt = (i, k) => v3(k[0] * hw(lvls[i]), lvls[i], k[1] * hw(lvls[i]));
    const st = [];
    const ins = [];
    for (let i = 0; i < lvls.length; i++) {
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4];
        st.push(makeStrut(pt(i, a), pt(i, b), 0.1));
        if (i < lvls.length - 1) {
          st.push(makeStrut(pt(i, a), pt(i + 1, a), 0.22));
          st.push(makeStrut(pt(i, a), pt(i + 1, b), 0.09));
          st.push(makeStrut(pt(i, b), pt(i + 1, a), 0.09));
        }
      }
    }
    st.push(makeStrut(v3(0, tH * 0.93, 0), v3(0, tH, 0), 0.14));
    armY.forEach((y, idx) => {
      [-1, 1].forEach(s => {
        const bw = hw(y), aw = armW[idx];
        st.push(makeStrut(v3(s * bw, y, 0), v3(s * aw, y, 0), 0.14));
        st.push(makeStrut(v3(s * bw, y + 2.2, 0), v3(s * aw, y, 0), 0.1));
        ins.push(makeStrut(v3(s * aw, y, 0), v3(s * aw, y - 2.3, 0), 0.22));
      });
    });
    return { st: mergeGeometries(st), ins: mergeGeometries(ins) };
  })();

  function buildTower(z) {
    const g = new Group();
    const sm = new Mesh(towerGeo.st, MAT.galvSteel);
    sm.castShadow = true;
    g.add(sm, new Mesh(towerGeo.ins, MAT.insulator));
    g.position.set(0, 0, z);
    scene.add(g);
    const pts = [];
    [-1, 1].forEach(s => armY.forEach((y, idx) => pts.push(v3(s * armW[idx], y - 2.3, z))));
    return pts;
  }

  function buildPole(z, hasDTR) {
    const g = new Group();
    const h = 11.0;
    const pole = new Mesh(new CylinderGeometry(0.16, 0.27, h, 10), MAT.concrete);
    pole.position.y = h / 2;
    pole.castShadow = true;
    g.add(pole);
    const arm = new Mesh(new BoxGeometry(5.6, 0.18, 0.22), MAT.galvSteel);
    arm.position.y = h - 0.45;
    g.add(arm);
    [-2.2, 0, 2.2].forEach(px => {
      const ins = new Mesh(new CylinderGeometry(0.09, 0.12, 0.7, 8), MAT.porcelain);
      ins.position.set(px, h - 0.05, 0);
      g.add(ins);
    });
    if (hasDTR) {
      const dtr = new Mesh(new BoxGeometry(1.2, 1.5, 0.95), MAT.xfTank);
      dtr.position.set(1.1, h - 2.8, 0);
      g.add(dtr);
    }
    g.position.set(0, 0, z);
    scene.add(g);
    return [-2.2, 0, 2.2].map(px => v3(px, h + 0.3, z));
  }

  function buildHouse(x, z, s, ry, isMain) {
    const g = new Group();
    const yb = terrainHeight(x, z);
    const body = new Mesh(new BoxGeometry(10, 5.6, 12), MAT.wall);
    body.position.y = 2.8;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const roof = new Mesh(new ConeGeometry(8.7, 3.6, 4), MAT.roof);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 7.4;
    roof.castShadow = true;
    g.add(roof);
    const door = new Mesh(new BoxGeometry(1.7, 3.0, 0.2), MAT.door);
    door.position.set(0, 1.5, 6.05);
    g.add(door);
    [[-3.1, 3.4, 6.05, false], [3.1, 3.4, 6.05, false], [5.05, 3.3, -1, true], [-5.05, 3.3, -1, true]].forEach(([wx, wy, wz, side]) => {
      const pane = new Mesh(new PlaneGeometry(1.75, 1.5), MAT.win);
      pane.position.set(wx, wy, wz);
      if (side) pane.rotation.y = Math.PI / 2 * (wx > 0 ? 1 : -1);
      g.add(pane);
      const gl = new Sprite(MAT.winGlow);
      gl.scale.set(7.2, 7.2, 1);
      gl.position.set(wx + (side ? (wx > 0 ? 0.5 : -0.5) : 0), wy, wz + (side ? 0 : 0.5));
      g.add(gl);
    });
    const mast = new Mesh(new CylinderGeometry(0.08, 0.09, 2.0, 8), MAT.galvSteel);
    mast.position.set(0, 6.6, 5.4);
    g.add(mast);
    g.scale.setScalar(s);
    g.rotation.y = ry;
    g.position.set(x, yb, z);
    scene.add(g);
    g.updateMatrixWorld(true);
    if (isMain) villageLight.position.set(x, yb + 6, z + 10 * s);
    return [-0.45, 0, 0.45].map(tx => v3(tx, 7.5, 5.4).applyMatrix4(g.matrixWorld));
  }

  // Trees
  {
    const count = isMobile ? 80 : 150;
    const crowns = new InstancedMesh(new SphereGeometry(1, 9, 7), new MeshStandardMaterial({ roughness: 0.9 }), count);
    const trunks = new InstancedMesh(new CylinderGeometry(0.16, 0.26, 1, 6), MAT.wood, count);
    const m4 = new Matrix4();
    const col = new Color();
    let n = 0;
    while (n < count) {
      const tx = (rand() < 0.5 ? -1 : 1) * (16 + rand() * 200);
      const tz = 60 - rand() * 700;
      if (Math.abs(tx) < 32 && ((tz < -80 && tz > -145) || (tz < -370 && tz > -435))) continue;
      if (Math.abs(tx) < 25 && tz < -545) continue;
      const ty = terrainHeight(tx, tz);
      const s = 1.8 + rand() * 2.3;
      m4.compose(v3(tx, ty + 1.0, tz), new Quaternion(), v3(1, 2, 1));
      trunks.setMatrixAt(n, m4);
      m4.compose(v3(tx, ty + 2.0 + s * 0.55, tz), new Quaternion(), v3(s * 1.1, s * 0.85, s * 1.1));
      crowns.setMatrixAt(n, m4);
      col.setHSL(0.24 + rand() * 0.08, 0.35, 0.21 + rand() * 0.1);
      crowns.setColorAt(n, col);
      n++;
    }
    scene.add(crowns, trunks);
  }

  // Assemble Complete Grid
  const colPoleZs = [30, 5, -20, -48, -80];
  const colPoles = colPoleZs.map((z, i) => buildPole(z, i === 2));
  spurTerminals.forEach(sp => {
    let best = colPoles[0], bestD = 9999;
    colPoleZs.forEach((pz, idx) => {
      const d = Math.abs(sp.z - pz);
      if (d < bestD) { bestD = d; best = colPoles[idx]; }
    });
    connectWires([sp.pts, best], { r: 0.036, sag: 0.025 });
  });

  const subUp = buildSubstation(-112);
  const subDown = buildSubstation(-402);
  const towers = [-175, -235, -295, -355].map(buildTower);
  const distPoles = [-445, -472, -499, -526, -553].map((z, i) => buildPole(z, i === 1 || i === 3));

  connectWires([...colPoles, subUp.gA], { r: 0.044, sag: 0.03 });
  connectWires([subUp.gB, ...towers, subDown.gA], { r: 0.075, sag: 0.04 });
  connectWires([subDown.gB, ...distPoles], { r: 0.042, sag: 0.03 });

  // Connect ALL 6 village houses!
  [
    [0, -576, 1.0, 0, true, 4],
    [-24, -540, 0.82, 0.34, false, 3],
    [26, -552, 0.78, -0.42, false, 3],
    [-34, -582, 0.9, 0.25, false, 4],
    [34, -590, 0.82, -0.25, false, 4],
    [-16, -612, 0.74, 0.08, false, 4]
  ].forEach(([x, z, s, ry, main, pIdx]) => {
    const terms = buildHouse(x, z, s, ry, main);
    connectWires([distPoles[pIdx], terms], { r: 0.026, sag: 0.035, mat: MAT.serviceWire });
  });

  // Energy pulses
  const pulsePos = new Float32Array(conductorCurves.length * 2 * 3);
  const pulseItems = [];
  conductorCurves.forEach((cObj, idx) => {
    for (let k = 0; k < 2; k++) {
      pulseItems.push({ curve: cObj.curve, sp: (reduceMotion ? 0 : 19) / Math.max(1, cObj.len), off: k * 0.5 + ((idx * 0.173) % 0.5) });
    }
  });
  const pulseGeo = new BufferGeometry();
  pulseGeo.setAttribute('position', new Float32BufferAttribute(pulsePos, 3));
  const pulseMat = new PointsMaterial({ map: pulseTex, size: 3.4, sizeAttenuation: true, transparent: true, depthWrite: false, blending: AdditiveBlending, color: 0xffe4a0 });
  const pulsePts = new Points(pulseGeo, pulseMat);
  pulsePts.frustumCulled = false;
  scene.add(pulsePts);

  const tmpV = v3();
  function updatePulses(t) {
    pulseItems.forEach((it, i) => {
      it.curve.getPoint((it.off + t * it.sp) % 1, tmpV);
      pulsePos[i * 3] = tmpV.x;
      pulsePos[i * 3 + 1] = tmpV.y;
      pulsePos[i * 3 + 2] = tmpV.z;
    });
    pulseGeo.attributes.position.needsUpdate = true;
  }
  updatePulses(0);

  // Interactive Stage Camera Presets (6 stages)
  const stages = [
    { pos: v3(-26, 20, 40), look: v3(-10, 18, -28), top: '#132645', hor: '#e9985a', sun: 1.7, lit: 0.05 },
    { pos: v3(38, 17, -86), look: v3(0, 7, -112), top: '#275ca3', hor: '#b9daf0', sun: 2.2, lit: 0.05 },
    { pos: v3(34, 34, -205), look: v3(0, 28, -245), top: '#1f5aa6', hor: '#cfe8f5', sun: 2.4, lit: 0.05 },
    { pos: v3(38, 17, -378), look: v3(0, 7, -402), top: '#3a5d96', hor: '#eab575', sun: 1.9, lit: 0.15 },
    { pos: v3(18, 11, -486), look: v3(0, 7, -526), top: '#20265c', hor: '#e47445', sun: 1.1, lit: 0.65 },
    { pos: v3(20, 14, -536), look: v3(-4, 5.5, -578), top: '#060c22', hor: '#15254d', sun: 0.38, lit: 1.0 }
  ];

  let activeStage = 0;
  let timeOverride = 'auto';
  let loadPeak = false;

  const camPos = stages[0].pos.clone();
  const camLook = stages[0].look.clone();
  let orbitTheta = 0;
  let orbitPhi = 0;
  let zoomOffset = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    orbitTheta = clamp(orbitTheta - (e.clientX - lastX) * 0.006, -1.2, 1.2);
    orbitPhi = clamp(orbitPhi - (e.clientY - lastY) * 0.004, -0.35, 0.45);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);
  canvas.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomOffset = clamp(zoomOffset + e.deltaY * 0.05, -24, 30);
  }, { passive: false });

  function onResize() {
    const w = stageWrap.clientWidth;
    const h = stageWrap.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.fov = w / Math.max(1, h) < 0.85 ? 64 : 50;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', onResize);
  onResize();

  const cTop = new Color();
  const cHor = new Color();
  const cWinOff = new Color(0x243440);
  const cWinOn = new Color(0xffcc66);
  let litVal = 0.05;
  let sunVal = 1.7;
  let lastT = performance.now();
  let elapsed = 0;
  let visible = true;

  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
  }, { rootMargin: '100px' }).observe(stageWrap);

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) { lastT = now; return; }
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    elapsed += dt * (loadPeak ? 1.85 : 1.0);

    const st = stages[activeStage];
    const k = 1 - Math.exp(-dt * 4.2);
    camPos.lerp(st.pos, k);
    camLook.lerp(st.look, k);

    let targetTop = st.top, targetHor = st.hor, targetSun = st.sun, targetLit = st.lit;
    if (timeOverride === 'day') { targetTop = '#2362ad'; targetHor = '#cce7f5'; targetSun = 2.3; targetLit = 0.02; }
    else if (timeOverride === 'night') { targetTop = '#050a1c'; targetHor = '#122042'; targetSun = 0.35; targetLit = 1.0; }

    cTop.lerp(new Color(targetTop), k);
    cHor.lerp(new Color(targetHor), k);
    sunVal = lerp(sunVal, targetSun, k);
    litVal = lerp(litVal, targetLit, k);

    skyMat.uniforms.top.value.copy(cTop);
    skyMat.uniforms.hor.value.copy(cHor);
    scene.fog.color.copy(cHor);
    hemiLight.color.copy(cTop).lerp(cHor, 0.5);
    sunLight.intensity = sunVal;
    sunLight.position.set(camPos.x + 80, 90, camPos.z + 40);
    sunLight.target.position.copy(camLook);
    skyDome.position.copy(camPos);

    MAT.win.color.copy(cWinOff).lerp(cWinOn, litVal);
    MAT.win.emissiveIntensity = litVal * (loadPeak ? 1.8 : 1.3);
    MAT.winGlow.opacity = litVal * 0.9;
    villageLight.intensity = litVal * 340;
    pulseMat.size = loadPeak ? 4.4 : 3.2;

    if (!dragging) {
      orbitTheta *= Math.exp(-dt * 1.4);
      orbitPhi *= Math.exp(-dt * 1.4);
    }

    const offset = camPos.clone().sub(camLook);
    const r = Math.max(12, offset.length() + zoomOffset);
    const baseTheta = Math.atan2(offset.x, offset.z) + orbitTheta + (reduceMotion ? 0 : Math.sin(elapsed * 0.35) * 0.04);
    const basePhi = clamp(Math.acos(clamp(offset.y / offset.length(), -0.95, 0.95)) + orbitPhi, 0.15, 1.35);

    camera.position.set(
      camLook.x + r * Math.sin(basePhi) * Math.sin(baseTheta),
      camLook.y + r * Math.cos(basePhi),
      camLook.z + r * Math.sin(basePhi) * Math.cos(baseTheta)
    );
    camera.lookAt(camLook);

    if (!reduceMotion) {
      turbines.forEach(tb => { tb.rotor.rotation.z = -(elapsed * tb.speed + tb.phase); });
      updatePulses(elapsed);
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);

  window.__v3Scene = {
    setStage: idx => {
      activeStage = clamp(idx, 0, stages.length - 1);
      zoomOffset = 0;
    },
    setTime: mode => { timeOverride = mode; },
    setLoad: peak => { loadPeak = !!peak; }
  };
})();
