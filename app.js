(() => {
  const $ = (id) => document.getElementById(id);
  const ui = {
    file: $("skin-file"), sample: $("sample-button"), status: $("file-status"),
    canvas: $("preview"), scale: $("voxel-scale"), scaleValue: $("scale-value"),
    armDetection: $("arm-detection"), transparent: $("transparent-count"),
    warning: $("trans-warning"), title: $("level-title"), export: $("export-button"),
    exportStatus: $("export-status"), stats: $("preview-stats")
  };
  const faces = ["top", "bottom", "right", "front", "left", "back"];
  const zeroRotation = { x: 0, y: 0, z: 0, w: 1 };
  let skinPixels = null, three = null, lastBuild = null, detectedSlim = false;

  // Skin UVs are split differently for left limbs; minecraft apparently needed the extra hassle.
  function partSpecs(slim) {
    const armWidth = slim ? 3 : 4;
    const map = (top, bottom, right, front, left, back) => ({ top, bottom, right, front, left, back });
    const arm = (x, y, width) => map(
      [x + 4, y, width, 4], [x + 4 + width, y, width, 4],
      [x, y + 4, 4, 12], [x + 4, y + 4, width, 12],
      [x + 4 + width, y + 4, 4, 12], [x + 8 + width, y + 4, width, 12]
    );
    return [
      { name: "Head", dims: [8, 8, 8], pivot: [0, 24, 0], centerOffset: [0, 4, 0],
        base: map([8, 0, 8, 8], [16, 0, 8, 8], [0, 8, 8, 8], [8, 8, 8, 8], [16, 8, 8, 8], [24, 8, 8, 8]),
        outer: map([40, 0, 8, 8], [48, 0, 8, 8], [32, 8, 8, 8], [40, 8, 8, 8], [48, 8, 8, 8], [56, 8, 8, 8]) },
      { name: "Torso", dims: [8, 12, 4], pivot: [0, 12, 0], centerOffset: [0, 6, 0],
        base: map([20, 16, 8, 4], [28, 16, 8, 4], [16, 20, 4, 12], [20, 20, 8, 12], [28, 20, 4, 12], [32, 20, 8, 12]),
        outer: map([20, 32, 8, 4], [28, 32, 8, 4], [16, 36, 4, 12], [20, 36, 8, 12], [28, 36, 4, 12], [32, 36, 8, 12]) },
      { name: "RightArm", dims: [armWidth, 12, 4], pivot: [-(4 + armWidth / 2), 24, 0], centerOffset: [0, -6, 0],
        base: arm(40, 16, armWidth), outer: arm(40, 32, armWidth) },
      { name: "LeftArm", dims: [armWidth, 12, 4], pivot: [4 + armWidth / 2, 24, 0], centerOffset: [0, -6, 0],
        base: arm(32, 48, armWidth), outer: arm(48, 48, armWidth) },
      { name: "RightLeg", dims: [4, 12, 4], pivot: [-2, 12, 0], centerOffset: [0, -6, 0],
        base: map([4, 16, 4, 4], [8, 16, 4, 4], [0, 20, 4, 12], [4, 20, 4, 12], [8, 20, 4, 12], [12, 20, 4, 12]),
        outer: map([4, 32, 4, 4], [8, 32, 4, 4], [0, 36, 4, 12], [4, 36, 4, 12], [8, 36, 4, 12], [12, 36, 4, 12]) },
      { name: "LeftLeg", dims: [4, 12, 4], pivot: [2, 12, 0], centerOffset: [0, -6, 0],
        base: map([20, 48, 4, 4], [24, 48, 4, 4], [16, 52, 4, 12], [20, 52, 4, 12], [24, 52, 4, 12], [28, 52, 4, 12]),
        outer: map([4, 48, 4, 4], [8, 48, 4, 4], [0, 52, 4, 12], [4, 52, 4, 12], [8, 52, 4, 12], [12, 52, 4, 12]) }
    ];
  }

  function readPixel(x, y) {
    const i = (y * 64 + x) * 4;
    return [skinPixels[i], skinPixels[i + 1], skinPixels[i + 2], skinPixels[i + 3]];
  }

  function setupPreview() {
    if (three) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x141416);
    renderer.outputEncoding = THREE.LinearEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    ui.canvas.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141416);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    camera.position.set(15, 13, 22);
    const grid = new THREE.GridHelper(40, 40, 0x222226, 0x222226);
    grid.position.y = -0.02;
    scene.add(grid);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 4, 0);
    controls.enableDamping = true;
    const root = new THREE.Group();
    scene.add(root);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const edgeGeo = new THREE.EdgesGeometry(boxGeo);
    const resize = () => {
      const w = ui.canvas.clientWidth || 1, h = ui.canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(ui.canvas);
    resize();
    const animate = () => {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    three = { renderer, scene, camera, controls, root, boxGeo, edgeGeo };
  }

  function readColor(rgba) {
    return { r: rgba[0] / 255, g: rgba[1] / 255, b: rgba[2] / 255, a: rgba[3] / 255 };
  }

  const axes = {
    top:    { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    bottom: { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    right:  { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    front:  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    left:   { normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    back:   { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }
  };

  function makeCube(part, faceName, u, v, color, depth, thickness, normalOffset, isOuter = false) {
    const spec = axes[faceName], dims = part.dims;
    const nHalf = (Math.abs(spec.normal[0]) ? dims[0] : Math.abs(spec.normal[1]) ? dims[1] : dims[2]) / 2;
    const uSize = (Math.abs(spec.u[0]) ? dims[0] : Math.abs(spec.u[1]) ? dims[1] : dims[2]);
    const vSize = (Math.abs(spec.v[0]) ? dims[0] : Math.abs(spec.v[1]) ? dims[1] : dims[2]);
    const planeOffsetU = (u + depth.w / 2) - uSize / 2;
    const planeOffsetV = vSize / 2 - (v + depth.h / 2);
    const center = [0, 0, 0];
    for (let i = 0; i < 3; i++) center[i] =
      spec.u[i] * planeOffsetU + spec.v[i] * planeOffsetV +
      spec.normal[i] * (nHalf + normalOffset);
    const sizes = [1, 1, 1];
    for (let i = 0; i < 3; i++) {
      if (spec.u[i]) sizes[i] = depth.w;
      if (spec.v[i]) sizes[i] = depth.h;
      if (spec.normal[i]) sizes[i] = thickness;
    }
    return {
      position: center.map((v) => v * Number(ui.scale.value)),
      scale: sizes.map((v) => v * Number(ui.scale.value)),
      color, transparent: color.a < 1, isOuter
    };
  }

  function checkedValue(name) {
    return document.querySelector(`input[name="${name}"]:checked`).value;
  }

  function faceCells(part, faceName, rect) {
    const [x, y, width, height] = rect;
    const grid = [];
    for (let row = 0; row < height; row++) {
      grid[row] = [];
      for (let col = 0; col < width; col++) grid[row][col] = readPixel(x + col, y + row);
    }
    const dims = axes[faceName];
    const uSize = Math.abs(dims.u[0]) ? part.dims[0] : Math.abs(dims.u[1]) ? part.dims[1] : part.dims[2];
    const vSize = Math.abs(dims.v[0]) ? part.dims[0] : Math.abs(dims.v[1]) ? part.dims[1] : part.dims[2];
    // UV rectangles can face a different way than the model axes; resize only when an arm uses 3px geometry.
    const cells = [];
    for (let row = 0; row < vSize; row++) {
      cells[row] = [];
      for (let col = 0; col < uSize; col++) {
        const sx = Math.min(width - 1, Math.floor(col * width / uSize));
        const sy = Math.min(height - 1, Math.floor(row * height / vSize));
        cells[row][col] = grid[sy][sx];
      }
    }
    return cells;
  }

  function greedyRects(grid, accept, opaqueMode = false) {
    const h = grid.length, w = grid[0]?.length || 0, used = Array.from({ length: h }, () => Array(w).fill(false));
    const out = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = grid[y][x];
      if (used[y][x] || !accept(px)) continue;
      const key = px.join(",");
      let rw = 1, rh = 1;
      while (x + rw < w && !used[y][x + rw] && accept(grid[y][x + rw]) && grid[y][x + rw].join(",") === key) rw++;
      let extend = true;
      while (y + rh < h && extend) {
        for (let xx = x; xx < x + rw; xx++) {
          if (used[y + rh][xx] || !accept(grid[y + rh][xx]) || grid[y + rh][xx].join(",") !== key) { extend = false; break; }
        }
        if (extend) rh++;
      }
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) used[yy][xx] = true;
      out.push({ x, y, w: rw, h: rh, color: readColor(opaqueMode ? [px[0], px[1], px[2], 255] : px) });
    }
    return out;
  }

  function createStatic(cube) {
    const node = {
      levelNodeStatic: {
        shape: 1000, material: 8,
        position: { x: cube.position[0], y: cube.position[1], z: cube.position[2] },
        scale: { x: cube.scale[0], y: cube.scale[1], z: cube.scale[2] },
        rotation: zeroRotation,
        color1: cube.color, isTransparent: cube.transparent
      }
    };
    return node;
  }

  function makeLevel() {
    const scale = Number(ui.scale.value);
    const armMode = checkedValue("arm-mode");
    const slim = armMode === "slim" || (armMode === "auto" && detectedSlim);
    const parts = partSpecs(slim), groups = [], previews = [], counts = { transparent: 0, overflow: 0, static: 0 };
    let remainingTransparent = 20;
    const transparentMode = checkedValue("alpha-mode") === "keep";
    for (const part of parts) {
      const childNodes = [], partCubes = [];
      const localPart = { ...part, dims: part.dims };
      const addCube = (cube) => {
        const localCube = { ...cube, position: cube.position.map((v, i) => v + part.centerOffset[i] * scale) };
        childNodes.push(createStatic(localCube));
        partCubes.push({ ...localCube, position: localCube.position.map((v, i) => v + part.pivot[i] * scale) });
      };
      addCube({
        position: [0, 0, 0],
        scale: part.dims.map((dimension) => (dimension - .04) * scale),
        color: { r: .12, g: .12, b: .12, a: 1 },
        transparent: false
      });
      const baseTileThickness = .04;
      for (const face of faces) {
        const cells = faceCells(part, face, part.base[face]);
        for (let row = 0; row < cells.length; row++) for (let col = 0; col < cells[row].length; col++) {
          const pixel = cells[row][col];
          if (pixel[3] === 0) continue;
          const rect = { x: col, y: row, w: 1, h: 1 };
          const color = readColor([pixel[0], pixel[1], pixel[2], 255]);
          addCube(makeCube(localPart, face, col, row, color, rect, baseTileThickness, -baseTileThickness / 2));
        }
      }
      const selectedOuterMode = checkedValue("overlay-mode");
      if (selectedOuterMode !== "off") {
        const outerMode = selectedOuterMode === "full" ? { offset: .5, thick: 1 } : { offset: .25, thick: .5 };
        const outerGrids = {};
        for (const face of faces) {
          const cells = faceCells(part, face, part.outer[face]);
          outerGrids[face] = cells;
          const opaqueRects = greedyRects(cells, (px) => px[3] === 255 || (!transparentMode && px[3] > 0 && px[3] < 255), !transparentMode);
          for (const rect of opaqueRects) {
            const cube = makeCube(localPart, face, rect.x, rect.y, rect.color, rect, outerMode.thick, outerMode.offset, true);
            addCube(cube);
          }
          if (transparentMode) {
            const alphaRects = greedyRects(cells, (px) => px[3] > 0 && px[3] < 255);
            for (const rect of alphaRects) {
              if (remainingTransparent > 0) {
                const cube = makeCube(localPart, face, rect.x, rect.y, rect.color, rect, outerMode.thick, outerMode.offset, true);
                addCube(cube);
                counts.transparent++; remainingTransparent--;
              } else {
                // GRAB's hard 20 transparent-block ceiling wins; spillover stays visible as opaque paint.
                const cube = makeCube(localPart, face, rect.x, rect.y, { ...rect.color, a: 1 }, rect, outerMode.thick, outerMode.offset, true);
                addCube(cube); counts.overflow++;
              }
            }
          }
        }

        // Neighboring overlay pixels get a little edge filler; minecraft's UV seams love to show up at the worst time.
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
          const faceA = faces[i], faceB = faces[j], a = axes[faceA], b = axes[faceB];
          if (dot(a.normal, b.normal) !== 0) continue;
          const edgeAxis = cross(a.normal, b.normal);
          const getEdge = (faceName, otherNormal) => {
            const axis = axes[faceName], grid = outerGrids[faceName];
            const horizontal = dot(axis.u, otherNormal) !== 0;
            const sign = horizontal ? dot(axis.u, otherNormal) : dot(axis.v, otherNormal);
            const len = horizontal ? grid[0].length : grid.length;
            const edgeIndex = sign > 0 ? len - 1 : 0;
            const list = [];
            for (let k = 0; k < (horizontal ? grid.length : grid[0].length); k++) {
              const row = horizontal ? k : edgeIndex, col = horizontal ? edgeIndex : k;
              const coord = horizontal ? grid.length / 2 - (k + .5) : k + .5 - grid[0].length / 2;
              const px = grid[row][col];
              const along = horizontal ? axis.v : axis.u;
              list.push({ coord: Math.round(coord * dot(along, edgeAxis) * 1000) / 1000, px });
            }
            return list;
          }
          const edgeA = getEdge(faceA, b.normal), edgeB = getEdge(faceB, a.normal);
          const byCoord = new Map(edgeB.map((entry) => [entry.coord, entry.px]));
          for (const entry of edgeA) {
            const other = byCoord.get(entry.coord);
            if (!other || entry.px[3] === 0 || other[3] === 0) continue;
            const nHalfA = (Math.abs(a.normal[0]) ? part.dims[0] : Math.abs(a.normal[1]) ? part.dims[1] : part.dims[2]) / 2;
            const nHalfB = (Math.abs(b.normal[0]) ? part.dims[0] : Math.abs(b.normal[1]) ? part.dims[1] : part.dims[2]) / 2;
            const position = [0, 0, 0];
            for (let axis = 0; axis < 3; axis++)
              position[axis] = (a.normal[axis] * (nHalfA + outerMode.offset) +
                b.normal[axis] * (nHalfB + outerMode.offset) +
                edgeAxis[axis] * entry.coord) * scale;
            const dimensions = [1, 1, 1];
            for (let axis = 0; axis < 3; axis++) {
              if (a.normal[axis]) dimensions[axis] = outerMode.thick;
              if (b.normal[axis]) dimensions[axis] = outerMode.thick;
            }
            const alpha = transparentMode ? (entry.px[3] + other[3]) / 510 : 1;
            const canKeepAlpha = alpha < 1 && remainingTransparent > 0;
            const color = {
              r: (entry.px[0] + other[0]) / 510,
              g: (entry.px[1] + other[1]) / 510,
              b: (entry.px[2] + other[2]) / 510,
              a: canKeepAlpha ? alpha : 1
            };
            addCube({ position, scale: dimensions.map((v) => v * scale), color, transparent: canKeepAlpha, isOuter: true });
            if (canKeepAlpha) { counts.transparent++; remainingTransparent--; }
            else if (alpha < 1) counts.overflow++;
          }
        }
      }

      groups.push({
        levelNodeGroup: {
          position: { x: part.pivot[0] * scale, y: part.pivot[1] * scale, z: part.pivot[2] * scale },
          scale: { x: 1, y: 1, z: 1 }, rotation: zeroRotation,
          childNodes, name: part.name, physicsObject: false, localPhysicsObject: false, mass: 0
        }
      });
      previews.push({ name: part.name, cubes: partCubes });
    }
    const starts = [
      { levelNodeStart: { position: { x: 6, y: .5, z: 0 }, rotation: zeroRotation, radius: .5, name: "start0" } },
      { levelNodeFinish: { position: { x: 8, y: .5, z: 0 }, radius: .5 } }
    ];
    const staticCount = groups.reduce((sum, group) => sum + group.levelNodeGroup.childNodes.length, 0);
    counts.static = staticCount;
    const complexity = staticCount * 2 + starts.length;
    return {
      level: {
        formatVersion: 0, title: ui.title.value.trim() || "Minecraft Skin", creators: "",
        description: "Minecraft skin statue made with mc2grab.", complexity,
        levelNodes: [...starts, ...groups], maxCheckpointCount: 0, tags: [],
        defaultSpawnPointID: 0, unlisted: false, showReplays: true
      },
      previews, counts, complexity
    };
  }

  function renderPreview(built) {
    setupPreview();
    while (three.root.children.length) {
      const child = three.root.children[0];
      three.root.remove(child);
      child.traverse((obj) => { if (obj.material) obj.material.dispose(); });
    }
    const vis = new Map([...document.querySelectorAll("[data-limb]")].map((el) => [el.dataset.limb, el.checked]));
    for (const part of built.previews) {
      const group = new THREE.Group();
      group.visible = vis.get(part.name) !== false;
      for (const cube of part.cubes) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: cube.transparent,
          opacity: cube.color.a,
          depthWrite: !cube.transparent
        });
        mat.color.r = cube.color.r;
        mat.color.g = cube.color.g;
        mat.color.b = cube.color.b;
        const mesh = new THREE.Mesh(three.boxGeo, mat);
        mesh.position.set(...cube.position);
        mesh.scale.set(...cube.scale);
        group.add(mesh);
        if (cube.isOuter) {
          const edges = new THREE.LineSegments(
            three.edgeGeo,
            new THREE.LineBasicMaterial({ color: 0x0b0b0d, transparent: true, opacity: 0.12, depthWrite: false })
          );
          edges.position.copy(mesh.position);
          edges.scale.copy(mesh.scale).multiplyScalar(1.005);
          group.add(edges);
        }
      }
      three.root.add(group);
    }
    const s = Number(ui.scale.value);
    three.root.position.y = 0;
    three.controls.target.set(0, 4 * (s / .25), 0);
    three.camera.position.set(15 * (s / .25), 13 * (s / .25), 22 * (s / .25));
    three.controls.update();
    const emptyMessage = $("preview-empty");
    emptyMessage.hidden = true;
  }

  function updateBuild() {
    if (!skinPixels) return;
    lastBuild = makeLevel();
    renderPreview(lastBuild);
    ui.transparent.textContent = `Transparent Blocks Used: ${lastBuild.counts.transparent} / 20`;
    ui.warning.textContent = lastBuild.counts.overflow
      ? `${lastBuild.counts.overflow} extra transparent patches converted to opaque to stay under GRAB's limit.`
      : "";
    ui.stats.textContent = `${lastBuild.counts.static + 2} blocks · ${lastBuild.complexity} complexity · ${lastBuild.counts.transparent}/20 trans`;
    ui.export.disabled = false;
  }

  async function loadImage(file, label) {
    if (!file || file.type !== "image/png") throw new Error("pick a PNG file, pls");
    const bitmap = await createImageBitmap(file);
    if (bitmap.width !== 64 || bitmap.height !== 64) {
      bitmap.close();
      throw new Error(`expected a 64 × 64 skin, got ${bitmap.width} × ${bitmap.height}`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    skinPixels = ctx.getImageData(0, 0, 64, 64).data;
    detectedSlim = skinPixels[(44 * 64 + 50) * 4 + 3] === 0;
    $("preview-empty").hidden = true;
    ui.armDetection.textContent = `auto · ${detectedSlim ? "3px" : "4px"}`;
    ui.status.textContent = `${label} // 64×64 // ${detectedSlim ? "slim" : "classic"} arms`;
    ui.export.disabled = false;
    updateBuild();
  }

  function sampleSkin() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 64, 64);
    const paint = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    paint(8, 0, 8, 8, "#d4ae83"); paint(8, 8, 8, 8, "#d4ae83");
    paint(0, 8, 8, 8, "#855f43"); paint(16, 8, 8, 8, "#855f43"); paint(24, 8, 8, 8, "#563f31");
    paint(20, 16, 8, 4, "#324a39"); paint(20, 20, 8, 12, "#42654c"); paint(32, 20, 8, 12, "#324a39");
    paint(4, 20, 4, 12, "#6d4435"); paint(44, 20, 4, 12, "#c18f62");
    paint(48, 36, 4, 12, "#c18f62");
    paint(36, 52, 4, 12, "#c18f62"); paint(20, 52, 4, 12, "#6d4435");
    paint(4, 36, 4, 12, "#283541"); paint(20, 36, 8, 12, "#374a3e"); paint(44, 36, 4, 12, "#b47f59");
    const png = c.toDataURL("image/png");
    fetch(png).then((r) => r.blob()).then((blob) => loadImage(new File([blob], "sample-skin.png", { type: "image/png" }), "sample-skin.png"))
      .catch((err) => { ui.status.textContent = `sample skin failed: ${err.message}`; });
  }

  async function exportLevel() {
    if (!lastBuild) return;
    ui.export.disabled = true;
    ui.exportStatus.textContent = "packing protobuf bytes...";
    try {
      const root = await protobuf.load(["./proto/level.proto"]);
      const Level = root.lookupType("COD.Level.Level");
      const err = Level.verify(lastBuild.level);
      if (err) throw new Error(err);
      const bytes = Level.encode(Level.create(lastBuild.level)).finish();
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${(lastBuild.level.title || "minecraft-skin").replace(/[^\w-]+/g, "_")}.level`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      ui.exportStatus.textContent = `${bytes.length} bytes written // ready for GRAB`;
    } catch (error) {
      console.error("[grab-export]", error);
      ui.exportStatus.textContent = `export failed: ${error.message}`;
    } finally {
      ui.export.disabled = false;
    }
  }

  ui.file.addEventListener("change", async (event) => {
    try { await loadImage(event.target.files[0], event.target.files[0]?.name); }
    catch (error) { ui.status.textContent = error.message; }
  });
  ui.sample.addEventListener("click", sampleSkin);
  ui.scale.addEventListener("input", () => { ui.scaleValue.value = `${Number(ui.scale.value).toFixed(2)}m`; updateBuild(); });
  document.querySelectorAll('input[name="arm-mode"], input[name="overlay-mode"], input[name="alpha-mode"]')
    .forEach((el) => el.addEventListener("change", updateBuild));
  ui.title.addEventListener("input", updateBuild);
  document.querySelectorAll("[data-limb]").forEach((el) => el.addEventListener("change", () => lastBuild && renderPreview(lastBuild)));
  ui.export.addEventListener("click", exportLevel);
  window.addEventListener("error", (event) => console.error("[app]", event.message));
})();
