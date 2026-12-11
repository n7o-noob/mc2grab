(() => {
  const $ = (id) => document.getElementById(id);
  const ui = {
    file: $("skin-file"), sample: $("sample-button"), status: $("file-status"),
    canvas: $("preview"), scale: $("voxel-scale"), scaleValue: $("scale-value"),
    uv: $("uv-canvas"), grid: $("grid-toggle"), savePng: $("save-png"),
    splitArms: $("split-arm-rig"), backElbowPivot: $("back-elbow-pivot"), tolerance: $("color-tolerance"),
    toleranceValue: $("tolerance-value"), baseplate: $("include-baseplate"),
    showOuter: $("show-outer"), mirrorToggle: $("mirror-toggle"),
    armDetection: $("arm-detection"),
    warning: $("trans-warning"), title: $("level-title"), export: $("export-button"),
    exportStatus: $("export-status"), stats: $("preview-stats"),
    modeButtons: [...document.querySelectorAll("[data-editor-mode]")],
    fileDirtyDot: $("file-dirty-dot"), saveDirtyDot: $("save-dirty-dot"),
    complexityMeter: $("complexity-meter"), complexityCount: $("complexity-count"),
    transparentBudget: $("transparent-budget"),
    toolButtons: [...document.querySelectorAll("[data-tool]")],
    brushIntensity: $("brush-intensity"), brushValue: $("brush-value"),
    colorSwatch: $("color-swatch"), colorLabel: $("color-label"),
    picker: $("color-picker"), pickerHeader: $("picker-header"),
    pickerClose: $("picker-close"), saturationValue: $("saturation-value"),
    svMarker: $("sv-marker"), hue: $("hue-input"), alpha: $("alpha-input"),
    alphaValue: $("alpha-value"), hex: $("hex-input"), recent: $("recent-swatches"),
    uvPosition: $("uv-position"), undo: $("undo-button"), redo: $("redo-button"),
    uvGuide: $("uv-guide"), viewBadge: $("view-badge"), outerEyeIcon: $("outer-eye-icon")
  };
  const faces = ["top", "bottom", "right", "front", "left", "back"];
  const zeroRotation = { x: 0, y: 0, z: 0, w: 1 };
  let skinPixels = null, meshingPixels = null, three = null, lastBuild = null, detectedSlim = false;
  let activeTool = "pencil", editorMode = "paint", editLayer = "base", gridVisible = true, outerVisible = true;
  let activeColor = { r: 245, g: 158, b: 11, a: 255 }, hsv = { h: 38, s: .96, v: .96 };
  let undoStack = [], redoStack = [], strokeStart = null, strokeChanged = false;
  let pixelsDirty = false;
  let paintingPointer = null, uvPaintingPointer = null, lastPaintPoint = null, lastUVPoint = null;
  let uvSource = null, recentColors = [], pickerDrag = null, lastPreviewScale = null;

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

  function splitArmPart(part) {
    const sideFaces = ["right", "front", "left", "back"];
    const segment = (index) => {
      const base = {}, outer = {};
      for (const face of sideFaces) {
        base[face] = [part.base[face][0], part.base[face][1] + index * 6, part.base[face][2], 6];
        outer[face] = [part.outer[face][0], part.outer[face][1] + index * 6, part.outer[face][2], 6];
      }
      base.top = index ? null : part.base.top;
      base.bottom = index ? part.base.bottom : null;
      outer.top = index ? null : part.outer.top;
      outer.bottom = index ? part.outer.bottom : null;
      const upper = index === 0;
      return {
        ...part,
        name: `${part.name === "RightArm" ? "Right" : "Left"}${upper ? "UpperArm" : "Forearm"}`,
        dims: [part.dims[0], upper ? 6 : 6.02, part.dims[2]],
        pivot: [
          part.pivot[0], upper ? 24 : 18,
          !upper && ui.backElbowPivot.checked ? -part.dims[2] / 2 : part.pivot[2]
        ],
        centerOffset: [
          0, -3,
          !upper && ui.backElbowPivot.checked ? part.centerOffset[2] + part.dims[2] / 2 : 0
        ],
        base, outer
      };
    };
    return [segment(0), segment(1)];
  }

  function selectedPartSpecs(slim) {
    const parts = partSpecs(slim);
    if (!ui.splitArms.checked) return parts;
    return parts.flatMap((part) => part.name.endsWith("Arm") ? splitArmPart(part) : [part]);
  }

  function readPixel(x, y) {
    const i = (y * 64 + x) * 4;
    const pixels = meshingPixels || skinPixels;
    return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
  }

  function snapSkinColors(pixels, tolerance) {
    if (!tolerance) return pixels;
    const colors = new Map(), representatives = [];
    for (let i = 0; i < pixels.length; i += 4) {
      const key = `${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`;
      if (colors.has(key)) continue;
      let representative = [pixels[i], pixels[i + 1], pixels[i + 2]];
      for (const candidate of representatives) {
        const distance = Math.abs(candidate[0] - representative[0]) +
          Math.abs(candidate[1] - representative[1]) + Math.abs(candidate[2] - representative[2]);
        if (distance <= tolerance) {
          representative = candidate;
          break;
        }
      }
      colors.set(key, representative);
      if (representative[0] === pixels[i] && representative[1] === pixels[i + 1] && representative[2] === pixels[i + 2])
        representatives.push(representative);
    }
    const snapped = new Uint8ClampedArray(pixels);
    for (let i = 0; i < snapped.length; i += 4) {
      const representative = colors.get(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
      snapped[i] = representative[0];
      snapped[i + 1] = representative[1];
      snapped[i + 2] = representative[2];
    }
    return snapped;
  }

  function setupPreview() {
    if (three) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.LinearEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    ui.canvas.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = null;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    camera.position.set(15, 13, 22);
    const grid = new THREE.GridHelper(40, 40, 0x2a2f34, 0x2a2f34);
    grid.position.y = -0.02;
    scene.add(grid);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 4, 0);
    controls.enableDamping = true;
    const root = new THREE.Group();
    scene.add(root);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const edgeGeo = new THREE.EdgesGeometry(boxGeo);
    const raycaster = new THREE.Raycaster();
    const resize = () => {
      const w = ui.canvas.clientWidth || 1, h = ui.canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(ui.canvas);
    resize();
    let frameCount = 0, lastFpsUpdate = performance.now();
    const animate = (now) => {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
      frameCount++;
      if (now - lastFpsUpdate >= 1000) {
        ui.viewBadge.textContent = `${Math.round(frameCount * 1000 / (now - lastFpsUpdate))} FPS · ${editLayer.toUpperCase()}`;
        frameCount = 0;
        lastFpsUpdate = now;
      }
    };
    requestAnimationFrame(animate);
    three = { renderer, scene, camera, controls, root, boxGeo, edgeGeo, raycaster };
    bind3DPainting(renderer.domElement);
  }

  function readColor(rgba) {
    return { r: rgba[0] / 255, g: rgba[1] / 255, b: rgba[2] / 255, a: rgba[3] / 255 };
  }

  const axes = {
    // UV row 0 is the back edge on top; bottom-face v is reversed.
    top:    { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    bottom: { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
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
      color, transparent: color.a < 1, isOuter,
      paintInfo: { partName: part.name, faceName, x: u, y: v, w: depth.w, h: depth.h, isOuter }
    };
  }

  function trimBaseTile(cube, part, faceName, rect, grid, thickness, scale) {
    if (faceName === "front" || faceName === "back") return cube;
    const spec = axes[faceName], trimmedAxes = faceName === "top" || faceName === "bottom" ? [0, 2] : [2];
    const isForearm = part.name === "RightForearm" || part.name === "LeftForearm";
    const inset = (axis) => isForearm ? (part.dims[axis] - .04) / part.dims[axis] : 1;
    const width = grid[0].length, height = grid.length;
    const trimEdge = (vector, axis, atStart, atEnd, startDirection, endDirection) => {
      if (!trimmedAxes.includes(axis)) return;
      if (atStart) {
        cube.position[axis] += vector[axis] * startDirection * thickness / (2 * inset(axis)) * scale;
        cube.scale[axis] -= thickness / inset(axis) * scale;
      }
      if (atEnd) {
        cube.position[axis] += vector[axis] * endDirection * thickness / (2 * inset(axis)) * scale;
        cube.scale[axis] -= thickness / inset(axis) * scale;
      }
    };
    const uAxis = spec.u.findIndex((value) => value !== 0);
    const vAxis = spec.v.findIndex((value) => value !== 0);
    trimEdge(spec.u, uAxis, rect.x === 0, rect.x + rect.w === width, 1, -1);
    trimEdge(spec.v, vAxis, rect.y === 0, rect.y + rect.h === height, -1, 1);
    return cube;
  }

  function checkedValue(name) {
    return document.querySelector(`input[name="${name}"]:checked`).value;
  }

  function faceCells(part, faceName, rect) {
    const dims = axes[faceName];
    const uSize = Math.round(Math.abs(dims.u[0]) ? part.dims[0] : Math.abs(dims.u[1]) ? part.dims[1] : part.dims[2]);
    const vSize = Math.round(Math.abs(dims.v[0]) ? part.dims[0] : Math.abs(dims.v[1]) ? part.dims[1] : part.dims[2]);
    if (!rect) return Array.from({ length: vSize }, () =>
      Array.from({ length: uSize }, () => [0, 0, 0, 0])
    );
    const [x, y, width, height] = rect;
    const grid = [];
    for (let row = 0; row < height; row++) {
      grid[row] = [];
      for (let col = 0; col < width; col++) grid[row][col] = readPixel(x + col, y + row);
    }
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

  function greedyRects(grid, accept, opaqueMode = false, skip = null) {
    const h = grid.length, w = grid[0]?.length || 0, used = Array.from({ length: h }, () => Array(w).fill(false));
    const out = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = grid[y][x];
      if (used[y][x] || skip?.[y]?.[x] || !accept(px)) continue;
      const key = px.join(",");
      let rw = 1, rh = 1;
      while (x + rw < w && !used[y][x + rw] && !skip?.[y]?.[x + rw] &&
        accept(grid[y][x + rw]) && grid[y][x + rw].join(",") === key) rw++;
      let extend = true;
      while (y + rh < h && extend) {
        for (let xx = x; xx < x + rw; xx++) {
          if (used[y + rh][xx] || skip?.[y + rh]?.[xx] ||
              !accept(grid[y + rh][xx]) || grid[y + rh][xx].join(",") !== key) { extend = false; break; }
        }
        if (extend) rh++;
      }
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) used[yy][xx] = true;
      out.push({ x, y, w: rw, h: rh, color: readColor(opaqueMode ? [px[0], px[1], px[2], 255] : px) });
    }
    return out;
  }

  function colorKey(color) {
    return [color.r, color.g, color.b, color.a].join(",");
  }

  function voxelEntries(part, faceName, grid) {
    const spec = axes[faceName], entries = [];
    const uSize = grid[0].length, vSize = grid.length;
    for (let row = 0; row < vSize; row++) for (let col = 0; col < uSize; col++) {
      const position = [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        const u = col + .5 - uSize / 2;
        const v = vSize / 2 - row - .5;
        position[axis] = Math.floor(spec.u[axis] * u + spec.v[axis] * v + part.dims[axis] / 2);
      }
      entries.push({ row, col, position, pixel: grid[row][col] });
    }
    return entries;
  }

  function greedyVoxelRects(dimensions, voxels) {
    const used = new Set(), blocks = [];
    const keyAt = (x, y, z) => {
      const voxel = voxels.get(`${x},${y},${z}`);
      return voxel ? `${colorKey(voxel.color || voxel)}:${voxel.throughAxis ?? -1}` : null;
    };
    for (let z = 0; z < dimensions[2]; z++) for (let y = 0; y < dimensions[1]; y++) for (let x = 0; x < dimensions[0]; x++) {
      const startKey = keyAt(x, y, z), startId = `${x},${y},${z}`;
      if (!startKey || used.has(startId)) continue;
      let width = 1, height = 1, depth = 1;
      while (x + width < dimensions[0] && !used.has(`${x + width},${y},${z}`) && keyAt(x + width, y, z) === startKey) width++;
      let extend = true;
      while (y + height < dimensions[1] && extend) {
        for (let xx = x; xx < x + width; xx++) {
          if (used.has(`${xx},${y + height},${z}`) || keyAt(xx, y + height, z) !== startKey) { extend = false; break; }
        }
        if (extend) height++;
      }
      extend = true;
      while (z + depth < dimensions[2] && extend) {
        for (let yy = y; yy < y + height && extend; yy++) for (let xx = x; xx < x + width; xx++) {
          if (used.has(`${xx},${yy},${z + depth}`) || keyAt(xx, yy, z + depth) !== startKey) { extend = false; break; }
        }
        if (extend) depth++;
      }
      for (let zz = z; zz < z + depth; zz++) for (let yy = y; yy < y + height; yy++) for (let xx = x; xx < x + width; xx++)
        used.add(`${xx},${yy},${zz}`);
      const voxel = voxels.get(startId);
      blocks.push({
        x, y, z, w: width, h: height, d: depth,
        color: voxel.color || voxel, throughAxis: voxel.throughAxis
      });
    }
    return blocks;
  }

  function throughLimbMesh(part, faceGrids) {
    const dimensions = part.dims.map(Math.round);
    const occupied = new Map(), faceMasks = Object.fromEntries(faces.map((face) => [
      face, faceGrids[face].map((row) => row.map(() => false))
    ]));
    const pairs = [
      { axis: 0, first: "right", second: "left" },
      { axis: 1, first: "top", second: "bottom" },
      { axis: 2, first: "front", second: "back" }
    ].sort((a, b) => dimensions[b.axis] - dimensions[a.axis]);

    for (const pair of pairs) {
      const firstEntries = voxelEntries(part, pair.first, faceGrids[pair.first]);
      const secondEntries = voxelEntries(part, pair.second, faceGrids[pair.second]);
      const transverseKey = (position) => position.filter((_, axis) => axis !== pair.axis).join(",");
      const secondAt = new Map(secondEntries.map((entry) => [transverseKey(entry.position), entry]));
      for (const first of firstEntries) {
        const second = secondAt.get(transverseKey(first.position));
        if (!second || first.pixel[3] !== 255 || second.pixel[3] !== 255 ||
            first.pixel[0] !== second.pixel[0] || first.pixel[1] !== second.pixel[1] || first.pixel[2] !== second.pixel[2]) continue;

        const path = [];
        for (let step = 0; step < dimensions[pair.axis]; step++) {
          const position = [...first.position];
          position[pair.axis] = step;
          path.push(position);
        }
        if (path.some((position) => occupied.has(position.join(",")))) continue;
        const color = readColor([first.pixel[0], first.pixel[1], first.pixel[2], 255]);
        for (const position of path) occupied.set(position.join(","), { color, throughAxis: pair.axis });
        faceMasks[pair.first][first.row][first.col] = true;
        faceMasks[pair.second][second.row][second.col] = true;
      }
    }

    if (!occupied.size) return null;
    const core = new Map();
    for (let z = 0; z < dimensions[2]; z++) for (let y = 0; y < dimensions[1]; y++) for (let x = 0; x < dimensions[0]; x++) {
      const id = `${x},${y},${z}`;
      if (!occupied.has(id)) core.set(id, { r: .12, g: .12, b: .12, a: 1 });
    }
    return {
      blocks: greedyVoxelRects(dimensions, occupied),
      coreBlocks: greedyVoxelRects(dimensions, core),
      faceMasks
    };
  }

  function addGridBlock(addCube, part, block, scale, core = false, throughAxis = null) {
    const center = [block.x + block.w / 2, block.y + block.h / 2, block.z + block.d / 2];
    const sizes = [block.w, block.h, block.d];
    const position = center.map((value, axis) => (value - part.dims[axis] / 2) * scale);
    const dimensions = sizes.map((value, axis) => value * scale);
    if (core) {
      for (let axis = 0; axis < 3; axis++) {
        const min = Math.max(block[["x", "y", "z"][axis]] - part.dims[axis] / 2, -part.dims[axis] / 2 + .02);
        const max = Math.min(block[["x", "y", "z"][axis]] + sizes[axis] - part.dims[axis] / 2, part.dims[axis] / 2 - .02);
        position[axis] = (min + max) / 2 * scale;
        dimensions[axis] = (max - min) * scale;
      }
    } else if (throughAxis !== null) {
      for (let axis = 0; axis < 3; axis++) {
        let min = block[["x", "y", "z"][axis]] - part.dims[axis] / 2;
        let max = min + sizes[axis];
        // Side UV tiles own the outer strips; don't let a through-block sit on their pixels.
        if (axis !== throughAxis) {
          if (block[["x", "y", "z"][axis]] === 0) min += .04;
          if (block[["x", "y", "z"][axis]] + sizes[axis] === part.dims[axis]) max -= .04;
        }
        position[axis] = (min + max) / 2 * scale;
        dimensions[axis] = (max - min) * scale;
      }
    }
    addCube({
      position, scale: dimensions, color: block.color,
      transparent: false, isOuter: false
    });
  }

  function mergeCornerCubes(cubes) {
    const groups = new Map();
    for (const cube of cubes) {
      const axis = cube.mergeAxis;
      const key = JSON.stringify([
        axis,
        cube.position.map((value, i) => i === axis ? null : Number(value.toFixed(8))),
        cube.scale.map((value) => Number(value.toFixed(8))),
        colorKey(cube.color), cube.transparent
      ]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(cube);
    }

    const merged = [];
    for (const list of groups.values()) {
      const axis = list[0].mergeAxis;
      list.sort((a, b) => a.position[axis] - b.position[axis]);
      let run = [];
      const emit = () => {
        if (!run.length) return;
        const first = run[0], last = run[run.length - 1];
        const cube = { ...first, position: [...first.position], scale: [...first.scale] };
        cube.position[axis] = (first.position[axis] + last.position[axis]) / 2;
        cube.scale[axis] *= run.length;
        delete cube.mergeAxis;
        merged.push(cube);
        run = [];
      };
      for (const cube of list) {
        const previous = run[run.length - 1];
        if (previous && Math.abs(cube.position[axis] - previous.position[axis]) >
            cube.scale[axis] + 1e-8) emit();
        run.push(cube);
      }
      emit();
    }
    return merged;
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
    meshingPixels = snapSkinColors(skinPixels, Number(ui.tolerance.value));
    const scale = Number(ui.scale.value);
    const armMode = checkedValue("arm-mode");
    const slim = armMode === "slim" || (armMode === "auto" && detectedSlim);
    const parts = selectedPartSpecs(slim), groups = [], previews = [], counts = { transparent: 0, overflow: 0, static: 0 };
    let remainingTransparent = 20;
    const transparentMode = checkedValue("alpha-mode") === "keep";
    for (const part of parts) {
      const childNodes = [], partCubes = [];
      const localPart = { ...part, dims: part.dims };
      const addCube = (cube) => {
        const isForearm = part.name === "RightForearm" || part.name === "LeftForearm";
        const inset = (axis) => (part.dims[axis] - .04) / part.dims[axis];
        const localCube = {
          ...cube,
          position: cube.position.map((v, i) =>
            (isForearm && (i === 0 || i === 2) ? v * inset(i) : v) + part.centerOffset[i] * scale
          ),
          scale: cube.scale.map((v, i) => isForearm && (i === 0 || i === 2) ? v * inset(i) : v)
        };
        childNodes.push(createStatic(localCube));
        partCubes.push({ ...localCube, position: localCube.position.map((v, i) => v + part.pivot[i] * scale) });
      };
      const baseTileThickness = .04;
      const baseGrids = Object.fromEntries(faces.map((face) => [face, faceCells(part, face, part.base[face])]));
      const firstBasePixel = baseGrids[faces[0]][0][0];
      const solidColor = firstBasePixel[3] === 255 &&
        faces.every((face) => baseGrids[face].every((row) => row.every((pixel) =>
          pixel[3] === 255 && pixel[0] === firstBasePixel[0] &&
          pixel[1] === firstBasePixel[1] && pixel[2] === firstBasePixel[2]
        )));
      if (solidColor) {
        addGridBlock(addCube, part, {
          x: 0, y: 0, z: 0, w: part.dims[0], h: part.dims[1], d: part.dims[2],
          color: readColor(firstBasePixel)
        }, scale);
      } else {
        const baseRects = Object.fromEntries(faces.map((face) => [
          face, greedyRects(baseGrids[face], (pixel) => pixel[3] > 0, true)
        ]));
        const through = throughLimbMesh(part, baseGrids);
        let selectedRects = baseRects, useThrough = false;
        if (through) {
          const trimmedRects = Object.fromEntries(faces.map((face) => [
            face, greedyRects(baseGrids[face], (pixel) => pixel[3] > 0, true, through.faceMasks[face])
          ]));
          const originalCount = 1 + faces.reduce((sum, face) => sum + baseRects[face].length, 0);
          const throughCount = through.blocks.length + through.coreBlocks.length +
            faces.reduce((sum, face) => sum + trimmedRects[face].length, 0);
          if (throughCount < originalCount) {
            useThrough = true;
            selectedRects = trimmedRects;
          }
        }

        if (useThrough) {
          for (const block of through.coreBlocks) addGridBlock(addCube, part, block, scale, true);
          for (const block of through.blocks) addGridBlock(addCube, part, block, scale, false, block.throughAxis);
        } else {
          addCube({
            position: [0, 0, 0],
            scale: part.dims.map((dimension) => (dimension - .04) * scale),
            color: { r: .12, g: .12, b: .12, a: 1 },
            transparent: false
          });
        }

        for (const face of faces) for (const rect of selectedRects[face]) {
          const cube = makeCube(localPart, face, rect.x, rect.y, rect.color, rect, baseTileThickness, -baseTileThickness / 2);
          addCube(trimBaseTile(cube, part, face, rect, baseGrids[face], baseTileThickness, scale));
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
        const cornerCubes = [];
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
            const color = {
              r: (entry.px[0] + other[0]) / 510,
              g: (entry.px[1] + other[1]) / 510,
              b: (entry.px[2] + other[2]) / 510,
              a: alpha
            };
            cornerCubes.push({
              position, scale: dimensions.map((v) => v * scale), color,
              transparent: alpha < 1, isOuter: true,
              mergeAxis: edgeAxis.findIndex((value) => value !== 0)
            });
          }
        }
        for (const cube of mergeCornerCubes(cornerCubes)) {
          if (cube.color.a < 1 && remainingTransparent > 0) {
            addCube(cube);
            counts.transparent++; remainingTransparent--;
          } else if (cube.color.a < 1) {
            addCube({ ...cube, color: { ...cube.color, a: 1 }, transparent: false });
            counts.overflow++;
          } else addCube(cube);
        }
      }

      groups.push({
        levelNodeGroup: {
          position: { x: part.pivot[0] * scale, y: part.pivot[1] * scale, z: part.pivot[2] * scale },
          scale: { x: 1, y: 1, z: 1 }, rotation: zeroRotation,
          childNodes, name: part.name, physicsObject: false, localPhysicsObject: false, mass: 0
        }
      });
      previews.push({ name: part.name, cubes: partCubes, part });
    }
    const starts = [
      { levelNodeStart: { position: { x: 6, y: .5, z: 0 }, rotation: zeroRotation, radius: .5, name: "start0" } },
      { levelNodeFinish: { position: { x: 8, y: .5, z: 0 }, radius: .5 } }
    ];
    const includeBaseplate = ui.baseplate.checked;
    const baseplate = {
      position: [0, -.5, 0], scale: [24, 1, 24],
      color: { r: 36 / 255, g: 59 / 255, b: 48 / 255, a: 1 },
      transparent: false, isOuter: false
    };
    const staticCount = groups.reduce((sum, group) => sum + group.levelNodeGroup.childNodes.length, 0) +
      Number(includeBaseplate);
    counts.static = staticCount;
    const complexity = staticCount * 2 + starts.length;
    if (includeBaseplate) previews.push({ name: "Baseplate", cubes: [baseplate] });
    return {
      level: {
        formatVersion: 0, title: ui.title.value.trim() || "Minecraft Skin", creators: "",
        description: "Minecraft skin statue made with mc2grab.", complexity,
        levelNodes: [...starts, ...groups, ...(includeBaseplate ? [createStatic(baseplate)] : [])],
        maxCheckpointCount: 0, tags: [],
        defaultSpawnPointID: 0, unlisted: false, showReplays: true
      },
      previews, parts, counts, complexity,
      outerMode: checkedValue("overlay-mode") === "full" ? { offset: .5, thick: 1 } : { offset: .25, thick: .5 }
    };
  }

  function gridLinesForPart(part, layer, scale, outerMode) {
    const positions = [];
    for (const face of faces) {
      const axis = axes[face], dims = part.dims;
      const uSize = Math.abs(axis.u[0]) ? dims[0] : Math.abs(axis.u[1]) ? dims[1] : dims[2];
      const vSize = Math.abs(axis.v[0]) ? dims[0] : Math.abs(axis.v[1]) ? dims[1] : dims[2];
      const uCells = Math.round(uSize), vCells = Math.round(vSize);
      const nHalf = (Math.abs(axis.normal[0]) ? dims[0] : Math.abs(axis.normal[1]) ? dims[1] : dims[2]) / 2;
      const faceOffset = layer === "base" ? .008 : outerMode.offset + outerMode.thick / 2 + .008;
      const centerOffset = part.pivot.map((value, i) => value + part.centerOffset[i]);
      const point = (u, v) => {
        const p = [0, 0, 0];
        for (let i = 0; i < 3; i++)
          p[i] = (centerOffset[i] + axis.u[i] * u + axis.v[i] * v +
            axis.normal[i] * (nHalf + faceOffset)) * scale;
        return p;
      };
      for (let edge = 0; edge <= uCells; edge++) {
        const u = edge * uSize / uCells - uSize / 2;
        positions.push(...point(u, vSize / 2), ...point(u, -vSize / 2));
      }
      for (let edge = 0; edge <= vCells; edge++) {
        const v = vSize / 2 - edge * vSize / vCells;
        positions.push(...point(-uSize / 2, v), ...point(uSize / 2, v));
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x11161a, transparent: true, opacity: layer === "base" ? .72 : .85,
      depthWrite: false
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.userData.paintIgnore = true;
    return lines;
  }

  function renderPreview(built) {
    setupPreview();
    while (three.root.children.length) {
      const child = three.root.children[0];
      three.root.remove(child);
      child.traverse((obj) => {
        if (obj.material) obj.material.dispose();
        if (obj.geometry && obj.geometry !== three.boxGeo && obj.geometry !== three.edgeGeo) obj.geometry.dispose();
      });
    }
    const vis = new Map([...document.querySelectorAll("[data-limb]")].map((el) =>
      [el.dataset.limb, el.getAttribute("aria-pressed") === "true"]));
    for (const part of built.previews) {
      const group = new THREE.Group();
      group.visible = vis.get(part.name) !== false;
      group.userData.partName = part.name;
      for (const cube of part.cubes) {
        if (cube.isOuter && (!outerVisible || !ui.showOuter.checked)) continue;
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
        mesh.userData.partName = part.name;
        mesh.userData.isOuter = cube.isOuter;
        mesh.userData.paintInfo = cube.paintInfo || null;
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
      if (gridVisible && part.part) {
        group.add(gridLinesForPart(part.part, "base", Number(ui.scale.value), built.outerMode));
        if (outerVisible && ui.showOuter.checked && checkedValue("overlay-mode") !== "off")
          group.add(gridLinesForPart(part.part, "outer", Number(ui.scale.value), built.outerMode));
      }
      three.root.add(group);
    }
    const s = Number(ui.scale.value);
    three.root.position.y = 0;
    if (lastPreviewScale === null) {
      three.controls.target.set(0, 4 * (s / .25), 0);
      three.camera.position.set(15 * (s / .25), 13 * (s / .25), 22 * (s / .25));
    } else if (lastPreviewScale !== s) {
      const offset = three.camera.position.clone().sub(three.controls.target);
      const ratio = s / lastPreviewScale;
      three.controls.target.set(0, 4 * (s / .25), 0);
      three.camera.position.copy(three.controls.target).addScaledVector(offset, ratio);
    }
    lastPreviewScale = s;
    three.controls.update();
    const emptyMessage = $("preview-empty");
    emptyMessage.hidden = true;
  }

  function syncArmVisibilityControls() {
    document.querySelectorAll(".arm-single").forEach((label) => { label.hidden = ui.splitArms.checked; });
    document.querySelectorAll(".arm-split").forEach((label) => { label.hidden = !ui.splitArms.checked; });
  }

  function refreshIcons() {
    window.lucide?.createIcons();
  }

  function updateOuterEyeIcon() {
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", ui.showOuter.checked ? "eye" : "eye-off");
    icon.setAttribute("aria-hidden", "true");
    ui.outerEyeIcon.replaceChildren(icon);
    refreshIcons();
  }

  function updateComplexityMeter(complexity, transparent) {
    const ratio = Math.max(complexity / 15000, transparent / 20);
    const filled = Math.min(10, Math.ceil(ratio * 10));
    const state = complexity > 15000 || transparent > 20 ? "over" : ratio >= .65 ? "high" : "safe";
    ui.complexityMeter.classList.remove("safe", "high", "over");
    ui.complexityMeter.classList.add(state);
    ui.complexityMeter.setAttribute("aria-valuenow", `${Math.min(complexity, 15000)}`);
    ui.complexityCount.textContent = `${complexity.toLocaleString()} / 15,000`;
    ui.transparentBudget.textContent = `${transparent} / 20 transparent`;
    ui.complexityMeter.querySelectorAll(".complexity-segments i").forEach((segment, index) =>
      segment.classList.toggle("filled", index < filled));
  }

  function updateDirtyIndicator() {
    ui.fileDirtyDot.hidden = !pixelsDirty;
    ui.saveDirtyDot.hidden = !pixelsDirty;
  }

  function paintRange(input) {
    const min = Number(input.min), max = Number(input.max);
    input.style.setProperty("--range-progress", `${(Number(input.value) - min) / (max - min) * 100}%`);
  }

  function updateBuild() {
    if (!skinPixels) return;
    lastBuild = makeLevel();
    renderPreview(lastBuild);
    ui.warning.textContent = lastBuild.counts.overflow
      ? `${lastBuild.counts.overflow} extra transparent patches converted to opaque to stay under GRAB's limit.`
      : "";
    ui.stats.textContent = `${lastBuild.counts.static + 2} blks · ${lastBuild.complexity} cmplx · ${lastBuild.counts.transparent}/20 trans`;
    updateComplexityMeter(lastBuild.complexity, lastBuild.counts.transparent);
    ui.export.disabled = false;
    ui.savePng.disabled = false;
    drawUV();
    refreshIcons();
  }

  function drawUV() {
    const context = ui.uv.getContext("2d");
    context.clearRect(0, 0, ui.uv.width, ui.uv.height);
    if (!skinPixels) return;
    if (!uvSource) {
      uvSource = document.createElement("canvas");
      uvSource.width = uvSource.height = 64;
    }
    const sourceContext = uvSource.getContext("2d");
    sourceContext.putImageData(new ImageData(new Uint8ClampedArray(skinPixels), 64, 64), 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(uvSource, 0, 0, ui.uv.width, ui.uv.height);
    if (ui.uvGuide.value !== "off") {
      const layer = ui.uvGuide.value;
      const colors = ["#f59e0b", "#ffcb6b", "#80baff", "#ff80c0", "#b9a0ff", "#ff8c70"];
      const parts = currentParts();
      context.lineWidth = Math.max(1, ui.uv.width / 512);
      parts.forEach((part, partIndex) => {
        for (const face of faces) {
          const [x, y, width, height] = part[layer][face];
          context.strokeStyle = colors[partIndex % colors.length];
          context.strokeRect(
            x * ui.uv.width / 64 + .5,
            y * ui.uv.height / 64 + .5,
            width * ui.uv.width / 64 - 1,
            height * ui.uv.height / 64 - 1
          );
        }
      });
    }
    if (gridVisible) {
      const stepX = ui.uv.width / 64, stepY = ui.uv.height / 64;
      context.beginPath();
      context.strokeStyle = "rgba(0, 0, 0, .48)";
      context.lineWidth = 1;
      for (let i = 0; i <= 64; i++) {
        const x = Math.round(i * stepX) + .5, y = Math.round(i * stepY) + .5;
        context.moveTo(x, 0); context.lineTo(x, ui.uv.height);
        context.moveTo(0, y); context.lineTo(ui.uv.width, y);
      }
      context.stroke();
    }
  }

  function currentParts() {
    return lastBuild?.parts || [];
  }

  function layerRegions(layer = editLayer) {
    const regions = [];
    for (const part of currentParts()) for (const face of faces) {
      const rect = part[layer][face];
      if (rect?.[2] && rect?.[3]) regions.push({ part, face, rect, area: rect[2] * rect[3] });
    }
    return regions;
  }

  function uvRegionAt(x, y, layer = editLayer) {
    return layerRegions(layer)
      .filter(({ rect }) => x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3])
      .sort((a, b) => b.area - a.area)[0] || null;
  }

  function uvPoint(event) {
    const bounds = ui.uv.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    return {
      x: Math.max(0, Math.min(63, Math.floor((event.clientX - bounds.left) / bounds.width * 64))),
      y: Math.max(0, Math.min(63, Math.floor((event.clientY - bounds.top) / bounds.height * 64)))
    };
  }

  function pixelIndex(x, y) {
    return (y * 64 + x) * 4;
  }

  function readSkinPixel(x, y) {
    const index = pixelIndex(x, y);
    return [skinPixels[index], skinPixels[index + 1], skinPixels[index + 2], skinPixels[index + 3]];
  }

  function writeSkinPixel(x, y, rgba) {
    if (x < 0 || x >= 64 || y < 0 || y >= 64) return false;
    const index = pixelIndex(x, y);
    if (skinPixels[index] === rgba[0] && skinPixels[index + 1] === rgba[1] &&
        skinPixels[index + 2] === rgba[2] && skinPixels[index + 3] === rgba[3]) return false;
    for (let channel = 0; channel < 4; channel++) skinPixels[index + channel] = rgba[channel];
    strokeChanged = true;
    return true;
  }

  function beginEdit() {
    if (!skinPixels || strokeStart) return;
    strokeStart = new Uint8ClampedArray(skinPixels);
    strokeChanged = false;
    lastPaintPoint = new Set();
  }

  function syncHistoryButtons() {
    ui.undo.disabled = undoStack.length === 0;
    ui.redo.disabled = redoStack.length === 0;
  }

  function finishEdit() {
    if (!strokeStart) return;
    if (strokeChanged) {
      undoStack.push(strokeStart);
      if (undoStack.length > 50) undoStack.shift();
      redoStack = [];
      syncHistoryButtons();
      ui.status.textContent = "Skin edited // use Save PNG to keep texture changes";
      pixelsDirty = true;
      updateDirtyIndicator();
      updateBuild();
    } else drawUV();
    strokeStart = null;
    strokeChanged = false;
    lastPaintPoint = null;
    lastUVPoint = null;
  }

  function applyUVStrokePoint(point, event) {
    if (activeTool === "bucket" && lastUVPoint) {
      lastUVPoint = point;
      return;
    }
    if (lastUVPoint) {
      const dx = point.x - lastUVPoint.x, dy = point.y - lastUVPoint.y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let step = 1; step <= steps; step++) {
        const x = Math.round(lastUVPoint.x + dx * step / steps);
        const y = Math.round(lastUVPoint.y + dy * step / steps);
        applyPaint(x, y, uvRegionAt(x, y), event.shiftKey);
      }
    } else applyPaint(point.x, point.y, uvRegionAt(point.x, point.y), event.shiftKey);
    lastUVPoint = point;
    drawUV();
  }

  function undoEdit(redo = false) {
    const source = redo ? redoStack : undoStack;
    const destination = redo ? undoStack : redoStack;
    if (!source.length || !skinPixels) return;
    destination.push(new Uint8ClampedArray(skinPixels));
    skinPixels = source.pop();
    pixelsDirty = true;
    updateDirtyIndicator();
    syncHistoryButtons();
    ui.status.textContent = redo ? "Edit restored" : "Edit undone";
    updateBuild();
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    let h = 0;
    if (delta) {
      if (max === r) h = ((g - b) / delta) % 6;
      else if (max === g) h = (b - r) / delta + 2;
      else h = (r - g) / delta + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h, s: max ? delta / max : 0, v: max };
  }

  function hsvToRgb(h, s, v) {
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    const sector = Math.floor(h / 60) % 6;
    const rgb = [
      [c, x, 0], [x, c, 0], [0, c, x],
      [0, x, c], [x, 0, c], [c, 0, x]
    ][sector].map((value) => Math.round((value + m) * 255));
    return { r: rgb[0], g: rgb[1], b: rgb[2] };
  }

  function colorHex(color = activeColor) {
    return `#${[color.r, color.g, color.b].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }

  function updateColorUI() {
    ui.colorSwatch.style.backgroundColor = `rgba(${activeColor.r}, ${activeColor.g}, ${activeColor.b}, ${activeColor.a / 255})`;
    ui.colorLabel.textContent = colorHex();
    if (document.activeElement !== ui.hex) ui.hex.value = colorHex();
    ui.alpha.value = activeColor.a;
    ui.alphaValue.value = `${activeColor.a}`;
    ui.hue.value = `${hsv.h}`;
    ui.saturationValue.style.backgroundImage =
      `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`;
    ui.svMarker.style.left = `${hsv.s * 100}%`;
    ui.svMarker.style.top = `${(1 - hsv.v) * 100}%`;
  }

  function setBrushColor(color, updateHsv = true) {
    activeColor = {
      r: Math.max(0, Math.min(255, Math.round(color.r))),
      g: Math.max(0, Math.min(255, Math.round(color.g))),
      b: Math.max(0, Math.min(255, Math.round(color.b))),
      a: Math.max(0, Math.min(255, Math.round(color.a)))
    };
    if (updateHsv) hsv = rgbToHsv(activeColor.r, activeColor.g, activeColor.b);
    updateColorUI();
  }

  function rememberColor() {
    const color = { ...activeColor };
    recentColors = [color, ...recentColors.filter((entry) => colorHex(entry) !== colorHex(color))].slice(0, 8);
    ui.recent.replaceChildren(...recentColors.map((entry) => {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.style.backgroundColor = `rgba(${entry.r}, ${entry.g}, ${entry.b}, ${entry.a / 255})`;
      swatch.title = `${colorHex(entry)} / alpha ${entry.a}`;
      swatch.dataset.color = [entry.r, entry.g, entry.b, entry.a].join(",");
      return swatch;
    }));
  }

  function mirrorTarget(region, x, y) {
    if (!region || !ui.mirrorToggle.checked) return null;
    const { part, face, rect } = region;
    let targetPart = part, targetFace = face;
    if (part.name === "Head" || part.name === "Torso") {
      if (face === "right") targetFace = "left";
      else if (face === "left") targetFace = "right";
    } else if (part.name.includes("Right")) {
      targetPart = currentParts().find((candidate) => candidate.name === part.name.replace("Right", "Left"));
    } else if (part.name.includes("Left")) {
      targetPart = currentParts().find((candidate) => candidate.name === part.name.replace("Left", "Right"));
    } else return null;
    if (!targetPart) return null;
    const targetRect = targetPart[editLayer][targetFace];
    return {
      x: targetRect[0] + targetRect[2] - 1 - Math.floor((x - rect[0]) * targetRect[2] / rect[2]),
      y: targetRect[1] + Math.floor((y - rect[1]) * targetRect[3] / rect[3]),
      region: { part: targetPart, face: targetFace, rect: targetRect, area: targetRect[2] * targetRect[3] }
    };
  }

  function brushColorAt(x, y, shiftKey = false) {
    const original = readSkinPixel(x, y);
    if (activeTool === "eraser") return [original[0], original[1], original[2], 0];
    if (activeTool === "lighten") {
      const factor = Number(ui.brushIntensity.value) / 100;
      const darken = shiftKey;
      return [
        ...original.slice(0, 3).map((channel) => Math.round(darken ? channel * (1 - factor) : channel + (255 - channel) * factor)),
        original[3]
      ];
    }
    if (activeTool === "noise") {
      const color = rgbToHsv(activeColor.r, activeColor.g, activeColor.b);
      const amount = Number(ui.brushIntensity.value) / 100;
      const jitter = (Math.random() * 2 - 1) * amount;
      const toned = hsvToRgb(color.h, Math.max(0, Math.min(1, color.s + jitter)), Math.max(0, Math.min(1, color.v + jitter)));
      return [toned.r, toned.g, toned.b, activeColor.a];
    }
    return [activeColor.r, activeColor.g, activeColor.b, activeColor.a];
  }

  function paintOne(x, y, shiftKey = false) {
    const key = `${x},${y}`;
    if (lastPaintPoint?.has(key)) return null;
    if (!lastPaintPoint) lastPaintPoint = new Set();
    lastPaintPoint.add(key);
    const color = brushColorAt(x, y, shiftKey);
    writeSkinPixel(x, y, color);
    return color;
  }

  function floodFill(x, y, region) {
    const rect = region?.rect || [0, 0, 64, 64];
    const [left, top, width, height] = rect;
    if (x < left || x >= left + width || y < top || y >= top + height) return;
    const seed = readSkinPixel(x, y);
    const same = (px) => px[0] === seed[0] && px[1] === seed[1] && px[2] === seed[2] && px[3] === seed[3];
    const pending = [[x, y]], visited = new Uint8Array(64 * 64);
    while (pending.length) {
      const [px, py] = pending.pop(), id = py * 64 + px;
      if (visited[id]) continue;
      visited[id] = 1;
      if (px < left || px >= left + width || py < top || py >= top + height || !same(readSkinPixel(px, py))) continue;
      const color = paintOne(px, py);
      const mirrored = mirrorTarget(region, px, py);
      if (mirrored && color) writeSkinPixel(mirrored.x, mirrored.y, color);
      pending.push([px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]);
    }
  }

  function applyPaint(x, y, region, shiftKey = false, samplePoint = null) {
    if (!skinPixels) return;
    if (activeTool === "eyedropper") {
      const [r, g, b, a] = readSkinPixel(samplePoint?.x ?? x, samplePoint?.y ?? y);
      setBrushColor({ r, g, b, a });
      return;
    }
    if (activeTool === "orbit") return;
    if (activeTool === "bucket") {
      floodFill(x, y, region);
      return;
    }
    const color = paintOne(x, y, shiftKey);
    const mirrored = mirrorTarget(region, x, y);
    if (mirrored && color) writeSkinPixel(mirrored.x, mirrored.y, color);
    drawUV();
  }

  function pixelFrom3DHit(intersection) {
    let object = intersection.object;
    while (object && !object.userData.partName) object = object.parent;
    if (!object?.userData.partName || !intersection.face) return null;
    const part = currentParts().find((candidate) => candidate.name === object.userData.partName);
    if (!part) return null;
    const normal = intersection.face.normal;
    let face;
    if (Math.abs(normal.y) > .5) face = normal.y > 0 ? "top" : "bottom";
    else if (Math.abs(normal.x) > .5) face = normal.x < 0 ? "right" : "left";
    else face = normal.z > 0 ? "front" : "back";
    const axis = axes[face], scale = Number(ui.scale.value);
    const center = part.pivot.map((value, i) => (value + part.centerOffset[i]) * scale);
    const relative = [
      (intersection.point.x - center[0]) / scale,
      (intersection.point.y - center[1]) / scale,
      (intersection.point.z - center[2]) / scale
    ];
    const dot = (vector) => relative[0] * vector[0] + relative[1] * vector[1] + relative[2] * vector[2];
    const uSize = Math.abs(axis.u[0]) ? part.dims[0] : Math.abs(axis.u[1]) ? part.dims[1] : part.dims[2];
    const vSize = Math.abs(axis.v[0]) ? part.dims[0] : Math.abs(axis.v[1]) ? part.dims[1] : part.dims[2];
    const col = Math.max(0, Math.min(uSize - 1, Math.floor(dot(axis.u) + uSize / 2)));
    const row = Math.max(0, Math.min(vSize - 1, Math.floor(vSize / 2 - dot(axis.v))));
    const pixelAtLayer = (layer) => {
      const rect = part[layer][face];
      return {
        x: rect[0] + Math.min(rect[2] - 1, Math.floor(col * rect[2] / uSize)),
        y: rect[1] + Math.min(rect[3] - 1, Math.floor(row * rect[3] / vSize)),
        region: { part, face, rect, area: rect[2] * rect[3] }
      };
    };
    const edit = pixelAtLayer(editLayer);
    const sampled = pixelAtLayer(object.userData.isOuter && ui.showOuter.checked ? "outer" : "base");
    return { ...edit, sampleX: sampled.x, sampleY: sampled.y };
  }

  function pick3DPixel(event) {
    if (!three || !lastBuild) return null;
    const bounds = three.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    three.scene.updateMatrixWorld(true);
    three.raycaster.setFromCamera(pointer, three.camera);
    const visibleGroups = three.root.children.filter((group) => group.visible);
    const hits = three.raycaster.intersectObjects(visibleGroups, true);
    for (const hit of hits) {
      if (hit.object.userData.paintIgnore) continue;
      const point = pixelFrom3DHit(hit);
      if (point) return point;
    }
    return null;
  }

  function bind3DPainting(canvas) {
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || activeTool === "orbit") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      paintingPointer = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      three.controls.enabled = false;
      beginEdit();
      const point = pick3DPixel(event);
      if (point) {
        applyPaint(point.x, point.y, point.region, event.shiftKey, { x: point.sampleX, y: point.sampleY });
        drawUV();
      }
    }, true);
    canvas.addEventListener("pointermove", (event) => {
      if (paintingPointer !== event.pointerId || !(event.buttons & 1) || activeTool === "bucket") return;
      const point = pick3DPixel(event);
      if (point) {
        applyPaint(point.x, point.y, point.region, event.shiftKey, { x: point.sampleX, y: point.sampleY });
        drawUV();
      }
    });
    const endStroke = (event) => {
      if (paintingPointer !== event.pointerId) return;
      paintingPointer = null;
      three.controls.enabled = true;
      finishEdit();
    };
    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointercancel", endStroke);
  }

  function updateHueColor() {
    const color = hsvToRgb(hsv.h, hsv.s, hsv.v);
    setBrushColor({ ...color, a: activeColor.a }, false);
  }

  function updateSaturationValue(event) {
    const bounds = ui.saturationValue.getBoundingClientRect();
    hsv.s = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    hsv.v = 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    updateHueColor();
  }

  function updateSVFromPointer(event) {
    if (!(event.buttons & 1)) return;
    updateSaturationValue(event);
  }

  function closeColorPicker() {
    if (!ui.picker.hidden) rememberColor();
    ui.picker.hidden = true;
  }

  function saveEditedPng() {
    if (!skinPixels) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    context.putImageData(new ImageData(new Uint8ClampedArray(skinPixels), 64, 64), 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) {
        ui.status.textContent = "PNG save failed: couldn't encode the edited skin";
        return;
      }
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = `${(ui.title.value.trim() || "minecraft-skin").replace(/[^\w-]+/g, "_")}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      pixelsDirty = false;
      updateDirtyIndicator();
      ui.status.textContent = "Edited 64×64 PNG saved";
    }, "image/png");
  }

  function layerPixelLocations(layer) {
    const locations = new Set();
    for (const part of partSpecs(
      checkedValue("arm-mode") === "slim" || (checkedValue("arm-mode") === "auto" && detectedSlim)
    )) for (const face of faces) {
      const [x, y, width, height] = part[layer][face];
      for (let row = 0; row < height; row++) for (let col = 0; col < width; col++)
        locations.add((y + row) * 64 + x + col);
    }
    return locations;
  }

  function transferLayer(sourceLayer, targetLayer, merge = false) {
    if (!skinPixels) return;
    beginEdit();
    if (sourceLayer === "clear") {
      for (const id of layerPixelLocations("outer")) {
        const x = id % 64, y = Math.floor(id / 64), px = readSkinPixel(x, y);
        writeSkinPixel(x, y, [px[0], px[1], px[2], 0]);
      }
    } else {
      const parts = partSpecs(checkedValue("arm-mode") === "slim" ||
        (checkedValue("arm-mode") === "auto" && detectedSlim));
      const visited = new Set();
      for (const part of parts) for (const face of faces) {
        const source = part[sourceLayer][face], target = part[targetLayer][face];
        const width = Math.min(source[2], target[2]), height = Math.min(source[3], target[3]);
        for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
          const sx = source[0] + col, sy = source[1] + row;
          const tx = target[0] + col, ty = target[1] + row, id = `${sx},${sy},${tx},${ty}`;
          if (visited.has(id)) continue;
          visited.add(id);
          const from = readSkinPixel(sx, sy), to = readSkinPixel(tx, ty);
          if (merge) {
            const a = from[3] / 255, under = to[3] / 255, alpha = a + under * (1 - a);
            const merged = alpha ? [
              Math.round((from[0] * a + to[0] * under * (1 - a)) / alpha),
              Math.round((from[1] * a + to[1] * under * (1 - a)) / alpha),
              Math.round((from[2] * a + to[2] * under * (1 - a)) / alpha),
              Math.round(alpha * 255)
            ] : [0, 0, 0, 0];
            writeSkinPixel(tx, ty, merged);
            writeSkinPixel(sx, sy, [from[0], from[1], from[2], 0]);
          } else writeSkinPixel(tx, ty, from);
        }
      }
    }
    finishEdit();
  }

  function setActiveTool(tool) {
    activeTool = tool;
    editorMode = tool === "orbit" ? "orbit" : "paint";
    ui.toolButtons.forEach((button) => button.setAttribute("aria-pressed", `${button.dataset.tool === tool}`));
    ui.modeButtons.forEach((button) => button.setAttribute("aria-pressed", `${button.dataset.editorMode === editorMode}`));
  }

  function processSkinImage(image, label) {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width !== height || width % 64 !== 0) {
      throw new Error(`expected a square skin with dimensions divisible by 64, got ${width} × ${height}`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("couldn't read the skin image");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, 64, 64);
    skinPixels = new Uint8ClampedArray(ctx.getImageData(0, 0, 64, 64).data);
    pixelsDirty = false;
    updateDirtyIndicator();
    undoStack = [];
    redoStack = [];
    syncHistoryButtons();
    detectedSlim = skinPixels[(44 * 64 + 50) * 4 + 3] === 0;
    $("preview-empty").hidden = true;
    ui.armDetection.textContent = `(${detectedSlim ? "3px" : "4px"})`;
    ui.status.textContent = `${label} // 64×64 // ${detectedSlim ? "slim" : "classic"} arms`;
    ui.export.disabled = false;
    updateBuild();
  }

  async function loadImage(file, label) {
    if (!file || file.type !== "image/png") throw new Error("pick a PNG file, pls");
    const bitmap = await createImageBitmap(file);
    try { processSkinImage(bitmap, label); }
    finally { bitmap.close(); }
  }

  function sampleSkin() {
    const image = new Image();
    image.onload = () => {
      try { processSkinImage(image, "image.png"); }
      catch (error) { ui.status.textContent = `sample skin failed: ${error.message}`; }
    };
    image.onerror = () => { ui.status.textContent = "sample skin failed: couldn't load ./image.png"; };
    ui.status.textContent = "loading image.png...";
    image.src = "./image.png";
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
    finally { event.target.value = ""; }
  });
  ui.sample.addEventListener("click", sampleSkin);
  ui.grid.addEventListener("click", () => {
    gridVisible = !gridVisible;
    ui.grid.setAttribute("aria-pressed", `${gridVisible}`);
    drawUV();
    if (lastBuild) renderPreview(lastBuild);
  });
  ui.savePng.addEventListener("click", saveEditedPng);
  document.querySelector('[data-command="open"]').addEventListener("click", () => ui.file.click());
  ui.scale.addEventListener("input", () => {
    ui.scaleValue.value = Number(ui.scale.value).toFixed(2);
    paintRange(ui.scale);
    updateBuild();
  });
  ui.scaleValue.addEventListener("input", () => {
    const value = Number(ui.scaleValue.value);
    if (!Number.isFinite(value)) return;
    ui.scale.value = `${Math.max(.1, Math.min(1, value))}`;
    paintRange(ui.scale);
    updateBuild();
  });
  ui.tolerance.addEventListener("input", () => {
    ui.toleranceValue.value = ui.tolerance.value;
    paintRange(ui.tolerance);
    updateBuild();
  });
  ui.toleranceValue.addEventListener("input", () => {
    const value = Number(ui.toleranceValue.value);
    if (!Number.isFinite(value)) return;
    ui.tolerance.value = `${Math.max(0, Math.min(15, Math.round(value)))}`;
    paintRange(ui.tolerance);
    updateBuild();
  });
  ui.splitArms.addEventListener("change", () => {
    syncArmVisibilityControls();
    updateBuild();
  });
  ui.backElbowPivot.addEventListener("change", updateBuild);
  ui.baseplate.addEventListener("change", updateBuild);
  document.querySelectorAll('input[name="arm-mode"], input[name="overlay-mode"], input[name="alpha-mode"]')
    .forEach((el) => el.addEventListener("change", updateBuild));
  document.querySelectorAll('input[name="edit-layer"]').forEach((el) => el.addEventListener("change", () => {
    editLayer = checkedValue("edit-layer");
    setActiveTool(activeTool);
    ui.viewBadge.textContent = `— FPS · ${editLayer.toUpperCase()}`;
    drawUV();
  }));
  ui.showOuter.addEventListener("change", () => {
    outerVisible = ui.showOuter.checked;
    updateOuterEyeIcon();
    if (lastBuild) renderPreview(lastBuild);
  });
  ui.brushIntensity.addEventListener("input", () => {
    ui.brushValue.value = `${ui.brushIntensity.value}%`;
  });
  ui.toolButtons.forEach((button) => button.addEventListener("click", () => setActiveTool(button.dataset.tool)));
  ui.modeButtons.forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.editorMode === "orbit") setActiveTool("orbit");
    else setActiveTool(activeTool === "orbit" ? "pencil" : activeTool);
  }));
  $("copy-base").addEventListener("click", (event) => {
    transferLayer("base", "outer");
    event.currentTarget.closest("details")?.removeAttribute("open");
  });
  $("merge-outer").addEventListener("click", (event) => {
    transferLayer("outer", "base", true);
    event.currentTarget.closest("details")?.removeAttribute("open");
  });
  $("clear-outer").addEventListener("click", (event) => {
    transferLayer("clear");
    event.currentTarget.closest("details")?.removeAttribute("open");
  });
  ui.undo.addEventListener("click", () => undoEdit());
  ui.redo.addEventListener("click", () => undoEdit(true));
  ui.title.addEventListener("input", updateBuild);
  document.querySelectorAll("[data-limb]").forEach((button) => button.addEventListener("click", () => {
    const visible = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", `${visible}`);
    button.setAttribute("aria-label", `${visible ? "Hide" : "Show"} ${button.dataset.limb}`);
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", visible ? "eye" : "eye-off");
    icon.setAttribute("aria-hidden", "true");
    button.replaceChildren(icon);
    refreshIcons();
    if (lastBuild) renderPreview(lastBuild);
  }));
  ui.export.addEventListener("click", exportLevel);
  $("uv-guide").addEventListener("change", drawUV);
  document.querySelectorAll("[data-uv-zoom]").forEach((button) => button.addEventListener("click", () => {
    const zoom = Number(button.dataset.uvZoom);
    ui.uv.style.width = `${Math.min(216 * zoom, 864)}px`;
    document.querySelectorAll("[data-uv-zoom]").forEach((option) =>
      option.setAttribute("aria-pressed", `${option === button}`));
  }));
  const drawerButtons = [...document.querySelectorAll(".drawer-buttons [data-drawer]")];
  const setDrawer = (drawer) => {
    const tool = document.querySelector(".tool");
    tool.dataset.drawer = drawer;
    drawerButtons.forEach((button) =>
      button.setAttribute("aria-pressed", `${button.dataset.drawer === drawer}`));
  };
  drawerButtons.forEach((button) => button.addEventListener("click", () => {
    const current = document.querySelector(".tool").dataset.drawer;
    setDrawer(current === button.dataset.drawer ? "" : button.dataset.drawer);
  }));
  const outlinerMedia = window.matchMedia("(max-width: 1100px)");
  const syncOutlinerDefault = () => { $("outliner-details").open = !outlinerMedia.matches; };
  syncOutlinerDefault();
  outlinerMedia.addEventListener("change", syncOutlinerDefault);
  document.querySelectorAll("[data-command]").forEach((button) => button.addEventListener("click", () => {
    const action = button.dataset.command;
    if (action === "undo") undoEdit();
    else if (action === "redo") undoEdit(true);
    else if (action === "export") exportLevel();
    else if (action === "copy-base") transferLayer("base", "outer");
    else if (action === "merge-outer") transferLayer("outer", "base", true);
    else if (action === "clear-outer") transferLayer("clear");
    else if (action === "split") {
      ui.splitArms.checked = !ui.splitArms.checked;
      ui.splitArms.dispatchEvent(new Event("change"));
    } else if (action === "baseplate") {
      ui.baseplate.checked = !ui.baseplate.checked;
      updateBuild();
    } else if (action === "drawer-uv" || action === "drawer-mesh") {
      setDrawer(action === "drawer-uv" ? "uv" : "mesh");
    }
    button.closest("details")?.removeAttribute("open");
  }));
  ui.uv.addEventListener("pointerdown", (event) => {
    if (activeTool === "orbit" || !skinPixels) return;
    const point = uvPoint(event);
    if (!point) return;
    event.preventDefault();
    uvPaintingPointer = event.pointerId;
    ui.uv.setPointerCapture(event.pointerId);
    beginEdit();
    applyUVStrokePoint(point, event);
  });
  ui.uv.addEventListener("pointermove", (event) => {
    const point = uvPoint(event);
    if (point) ui.uvPosition.textContent = `${point.x}, ${point.y}`;
    if (uvPaintingPointer !== event.pointerId || !(event.buttons & 1)) return;
    if (point) applyUVStrokePoint(point, event);
  });
  const endUVStroke = (event) => {
    if (uvPaintingPointer !== event.pointerId) return;
    uvPaintingPointer = null;
    finishEdit();
  };
  ui.uv.addEventListener("pointerup", endUVStroke);
  ui.uv.addEventListener("pointercancel", endUVStroke);

  ui.colorSwatch.addEventListener("click", () => {
    if (ui.picker.hidden) ui.picker.hidden = false;
    else closeColorPicker();
  });
  ui.pickerClose.addEventListener("click", closeColorPicker);
  ui.hue.addEventListener("input", () => {
    hsv.h = Number(ui.hue.value);
    updateHueColor();
  });
  ui.alpha.addEventListener("input", () => {
    activeColor.a = Number(ui.alpha.value);
    updateColorUI();
  });
  ui.hex.addEventListener("change", () => {
    const match = /^#?([0-9a-f]{6})$/i.exec(ui.hex.value.trim());
    if (!match) {
      ui.status.textContent = "Color must be a six-digit hex value";
      ui.hex.value = colorHex();
      return;
    }
    const value = match[1];
    setBrushColor({
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16),
      a: activeColor.a
    });
  });
  ui.saturationValue.addEventListener("pointerdown", (event) => {
    ui.saturationValue.setPointerCapture(event.pointerId);
    updateSaturationValue(event);
  });
  ui.saturationValue.addEventListener("pointermove", updateSVFromPointer);
  ui.recent.addEventListener("click", (event) => {
    const color = event.target.closest("button")?.dataset.color;
    if (color) {
      const [r, g, b, a] = color.split(",").map(Number);
      setBrushColor({ r, g, b, a });
    }
  });
  ui.pickerHeader.addEventListener("pointerdown", (event) => {
    if (event.target === ui.pickerClose || event.button !== 0) return;
    const bounds = ui.picker.getBoundingClientRect();
    pickerDrag = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    ui.pickerHeader.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  ui.pickerHeader.addEventListener("pointermove", (event) => {
    if (!pickerDrag || !(event.buttons & 1)) return;
    ui.picker.style.left = `${Math.max(0, event.clientX - pickerDrag.x)}px`;
    ui.picker.style.top = `${Math.max(38, event.clientY - pickerDrag.y)}px`;
    ui.picker.style.right = "auto";
  });
  const endPickerDrag = () => { pickerDrag = null; };
  ui.pickerHeader.addEventListener("pointerup", endPickerDrag);
  ui.pickerHeader.addEventListener("pointercancel", endPickerDrag);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !ui.picker.hidden) {
      closeColorPicker();
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.target.matches("input, textarea, [contenteditable=true]")) return;
    if (event.key.toLowerCase() === "z") {
      event.preventDefault();
      undoEdit(event.shiftKey);
    } else if (event.key.toLowerCase() === "y") {
      event.preventDefault();
      undoEdit(true);
    }
  });
  paintRange(ui.scale);
  paintRange(ui.tolerance);
  setBrushColor(activeColor);
  syncHistoryButtons();
  ui.grid.setAttribute("aria-pressed", "true");
  ui.scaleValue.value = Number(ui.scale.value).toFixed(2);
  ui.uv.style.width = "216px";
  syncArmVisibilityControls();
  setActiveTool("pencil");
  refreshIcons();
  window.addEventListener("error", (event) => console.error("[app]", event.message));
})();
