let THREE = null;
let divisionPanelTemplate = null;
let divisionPanelTemplateMetrics = null;

const MATERIALS = {
  panel: { color: 0x555852, roughness: 0.78, metalness: 0.36 },
  panelDark: { color: 0x24282a, roughness: 0.7, metalness: 0.35 },
  bezel: { color: 0x151719, roughness: 0.66, metalness: 0.55 },
  black: { color: 0x0b0d0f, roughness: 0.58, metalness: 0.18 },
  rubber: { color: 0x161515, roughness: 0.88, metalness: 0.06 },
  metal: { color: 0x6f7068, roughness: 0.5, metalness: 0.72 },
  screw: { color: 0x262523, roughness: 0.48, metalness: 0.82 },
  glass: { color: 0x102524, roughness: 0.18, metalness: 0.1 },
};

const EMISSIVE = {
  green: 0x6dfbb0,
  amber: 0xffc454,
  red: 0xff4d3b,
};

export function setCockpitThree(three) {
  THREE = three;
}

export function setDivisionPanelTemplate(template) {
  useThree();
  divisionPanelTemplate = template || null;
  divisionPanelTemplateMetrics = null;
  if (!divisionPanelTemplate) return;
  const bodyBox = new THREE.Box3();
  const screwMeshes = [];
  let bodyMeshCount = 0;
  divisionPanelTemplate.updateMatrixWorld(true);
  divisionPanelTemplate.traverse((object) => {
    if (!object.isMesh) return;
    if (isDivisionScrewMesh(object)) {
      screwMeshes.push(object);
      return;
    }
    bodyBox.expandByObject(object);
    bodyMeshCount += 1;
  });

  const box = bodyMeshCount ? bodyBox : new THREE.Box3().setFromObject(divisionPanelTemplate);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const safeSize = new THREE.Vector3(
    Math.max(0.001, size.x),
    Math.max(0.001, size.y),
    Math.max(0.001, size.z)
  );
  divisionPanelTemplateMetrics = {
    center,
    size: safeSize,
    screws: screwMeshes.map((mesh) => {
      const screwBox = new THREE.Box3().setFromObject(mesh);
      const screwSize = new THREE.Vector3();
      const screwCenter = new THREE.Vector3();
      screwBox.getSize(screwSize);
      screwBox.getCenter(screwCenter);
      return {
        source: mesh,
        offsetX: (screwCenter.x - center.x) / safeSize.x,
        offsetY: -(screwCenter.z - center.z) / safeSize.z,
        size: screwSize,
      };
    }),
  };
}

export async function loadDivisionPanelTemplate({ GLTFLoader, loader, url } = {}) {
  if (!url) throw new Error('loadDivisionPanelTemplate requires a url.');
  const modelLoader = loader || (GLTFLoader ? new GLTFLoader() : null);
  if (!modelLoader) throw new Error('loadDivisionPanelTemplate requires a GLTFLoader class or loader instance.');
  const gltf = await new Promise((resolve, reject) => {
    modelLoader.load(url, resolve, undefined, reject);
  });
  const template = gltf.scene || gltf.scenes?.[0];
  setDivisionPanelTemplate(template);
  return template;
}

export function createCockpitPanel({ THREE: three, layout, endpointHandlers = {}, divisionPanelTemplate: template } = {}) {
  useThree(three);
  if (template) setDivisionPanelTemplate(template);
  if (!layout) throw new Error('createCockpitPanel requires a layout.');
  const root = new THREE.Group();
  root.name = layout.name || 'generated_cockpit_panel_package';
  root.userData.cockpitLayoutVersion = layout.version;
  root.userData.endpointHandlers = endpointHandlers;

  for (const panel of layout.panels || []) {
    root.add(createPanelGroup(layout, panel));
  }

  return root;
}

export function createCockpitRuntime({ THREE: three, root, camera, domElement, endpointHandlers = {} } = {}) {
  useThree(three);
  if (!root || !camera || !domElement) {
    throw new Error('createCockpitRuntime requires root, camera, and domElement.');
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const controls = new Map();
  root.traverse((object) => {
    if (object.userData?.controlId && object.userData.controlData) {
      controls.set(object.userData.controlId, object.userData.controlData);
    }
  });

  function handlePointerDown(event) {
    const rect = domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(root.children, true);
    for (const hit of hits) {
      const controlRoot = findControlRoot(hit.object);
      if (!controlRoot) continue;
      const control = controlRoot.userData.controlData;
      const previousState = control.state;
      dispatch(control, 'onPress', endpointHandlers, { hit });
      cycleControl(controlRoot, control);
      dispatchInteraction(control, previousState, endpointHandlers, { hit, state: control.state, previousState });
      dispatch(control, 'onStateChanged', endpointHandlers, { hit, state: control.state, previousState });
      return control;
    }
    return null;
  }

  domElement.addEventListener('pointerdown', handlePointerDown);

  return {
    controls,
    disconnect() {
      domElement.removeEventListener('pointerdown', handlePointerDown);
    },
    dispatch(controlId, eventName, payload = {}) {
      const control = controls.get(controlId);
      if (control) dispatch(control, eventName, endpointHandlers, payload);
    },
    setState(controlId, state) {
      const controlRoot = root.getObjectByName(`control_${controlId}`);
      if (!controlRoot) return;
      const control = controlRoot.userData.controlData;
      control.state = state;
      applyControlState(controlRoot, control);
      dispatch(control, 'onStateChanged', endpointHandlers, { state });
    },
  };
}

function createPanelGroup(layout, panel) {
  const group = new THREE.Group();
  group.name = `panel_${panel.id}`;
  group.userData.kind = 'panel';
  group.userData.panelId = panel.id;
  group.position.set(panel.position?.x || 0, panel.position?.y || 0, panel.position?.z || 0);
  group.rotation.set(
    THREE.MathUtils.degToRad(panel.rotation?.x || 0),
    THREE.MathUtils.degToRad(panel.rotation?.y || 0),
    THREE.MathUtils.degToRad(panel.rotation?.z || 0)
  );

  const thickness = panel.thickness || 0.12;
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(panel.width, panel.height, thickness),
    material({ ...MATERIALS.panel, color: panel.color || MATERIALS.panel.color })
  );
  plate.name = 'panel_plate';
  plate.position.z = -thickness / 2;
  plate.userData.panelId = panel.id;
  group.add(plate);

  addPanelScrews(group, panel.width, panel.height);

  for (const division of panel.divisions || []) {
    group.add(createDivision(panel, division));
  }

  for (const control of panel.controls || []) {
    const type = (layout.catalog || []).find((item) => item.id === control.type);
    const section = (panel.sections || [])[0];
    if (!type || !section) continue;
    const mesh = createControl(type, control, section);
    const center = getControlCenter(section, control);
    mesh.position.set(center.x, center.y, 0.08);
    group.add(mesh);
  }

  return group;
}

function createDivision(panel, division) {
  if (divisionPanelTemplate && divisionPanelTemplateMetrics) {
    return createTemplateDivision(panel, division);
  }
  return createProceduralDivision(panel, division);
}

function createTemplateDivision(panel, division) {
  const bounds = division.bounds;
  const height = division.height || 0.05;
  const group = new THREE.Group();
  group.name = `division_${division.id}`;
  group.userData.kind = 'division';
  group.userData.panelId = panel.id;
  group.userData.divisionId = division.id;

  const clone = divisionPanelTemplate.clone(true);
  clone.name = `division_${division.id}_asset`;
  clone.position.copy(divisionPanelTemplateMetrics.center).multiplyScalar(-1);
  const screwClones = [];
  clone.traverse((object) => {
    if (object.isMesh && isDivisionScrewMesh(object)) {
      screwClones.push(object);
      return;
    }
    if (!object.isMesh) return;
    object.material = cloneMaterial(object.material);
    object.castShadow = true;
    object.receiveShadow = true;
    object.userData = { ...group.userData };
  });
  for (const screw of screwClones) {
    screw.parent?.remove(screw);
  }

  const fitted = new THREE.Group();
  fitted.name = `division_${division.id}_fitted_asset`;
  fitted.rotation.x = Math.PI / 2;
  fitted.scale.set(
    bounds.w / divisionPanelTemplateMetrics.size.x,
    height / divisionPanelTemplateMetrics.size.y,
    bounds.h / divisionPanelTemplateMetrics.size.z
  );
  fitted.position.set(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, 0.035 + height / 2);
  fitted.userData = { ...group.userData };
  fitted.add(clone);
  group.add(fitted);
  for (const screwPart of divisionPanelTemplateMetrics.screws || []) {
    group.add(createConstantDivisionScrew(panel, division, bounds, screwPart, 0.035 + height));
  }
  return group;
}

function createConstantDivisionScrew(panel, division, bounds, screwPart, topZ) {
  const groupUserData = {
    kind: 'division',
    panelId: panel.id,
    divisionId: division.id,
  };
  const screw = screwPart.source.clone(false);
  screw.name = `division_${division.id}_${screwPart.source.name}`;
  screw.position.set(0, 0, 0);
  screw.rotation.copy(screwPart.source.rotation);
  screw.scale.copy(screwPart.source.scale);
  screw.material = cloneMaterial(screwPart.source.material);
  screw.castShadow = true;
  screw.receiveShadow = true;
  screw.userData = { ...groupUserData };

  const holder = new THREE.Group();
  holder.name = `${screw.name}_constant_size`;
  holder.position.set(
    bounds.x + bounds.w / 2 + screwPart.offsetX * bounds.w,
    bounds.y + bounds.h / 2 + screwPart.offsetY * bounds.h,
    topZ + Math.max(0.004, screwPart.size.y / 2)
  );
  holder.rotation.x = Math.PI / 2;
  holder.userData = { ...groupUserData };
  holder.add(screw);
  return holder;
}

function createProceduralDivision(panel, division) {
  const bounds = division.bounds;
  const height = division.height || 0.05;
  const border = division.border || 0.045;
  const group = new THREE.Group();
  group.name = `division_${division.id}`;
  group.userData.kind = 'division';
  group.userData.panelId = panel.id;
  group.userData.divisionId = division.id;

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bounds.w, bounds.h, height),
    material({ ...MATERIALS.panel, color: 0x505147 })
  );
  plate.position.set(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, 0.035 + height / 2);
  plate.userData = { ...group.userData };
  group.add(plate);

  const railMat = material({ color: 0xd5c3a2, roughness: 0.52, metalness: 0.28 });
  addRail(group, bounds.x + bounds.w / 2, bounds.y + border / 2, bounds.w, border, 0.045 + height, railMat, division.id);
  addRail(group, bounds.x + bounds.w / 2, bounds.y + bounds.h - border / 2, bounds.w, border, 0.045 + height, railMat, division.id);
  addRail(group, bounds.x + border / 2, bounds.y + bounds.h / 2, border, bounds.h, 0.045 + height, railMat, division.id);
  addRail(group, bounds.x + bounds.w - border / 2, bounds.y + bounds.h / 2, border, bounds.h, 0.045 + height, railMat, division.id);

  const inset = Math.max(border * 1.35, 0.08);
  const screws = [
    [bounds.x + inset, bounds.y + inset],
    [bounds.x + bounds.w - inset, bounds.y + inset],
    [bounds.x + inset, bounds.y + bounds.h - inset],
    [bounds.x + bounds.w - inset, bounds.y + bounds.h - inset],
  ];
  if (bounds.w > 1.2) screws.push([bounds.x + bounds.w / 2, bounds.y + inset], [bounds.x + bounds.w / 2, bounds.y + bounds.h - inset]);
  if (bounds.h > 1.2) screws.push([bounds.x + inset, bounds.y + bounds.h / 2], [bounds.x + bounds.w - inset, bounds.y + bounds.h / 2]);
  for (const [x, y] of screws) addScrew(group, x, y, 0.075 + height);
  return group;
}

function cloneMaterial(source) {
  if (Array.isArray(source)) return source.map((material) => cloneMaterial(material));
  return source?.clone ? source.clone() : material(MATERIALS.panel);
}

function isDivisionScrewMesh(object) {
  return object.name.toLowerCase().startsWith('cylinder');
}

function addRail(group, x, y, w, h, z, railMaterial, divisionId) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.024), railMaterial.clone());
  rail.name = `division_${divisionId}_rail`;
  rail.position.set(x, y, z);
  rail.userData = { ...group.userData };
  group.add(rail);
}

function createControl(type, control, section) {
  const group = new THREE.Group();
  group.name = `control_${control.id}`;
  group.userData.kind = 'control';
  group.userData.controlId = control.id;
  group.userData.controlData = control;
  group.userData.typeId = type.id;

  const cellSize = getCellSize(section);
  const width = Math.max(0.18, cellSize.w * (control.cell?.w || type.footprint.w || 1) * 0.78);
  const height = Math.max(0.18, cellSize.h * (control.cell?.h || type.footprint.h || 1) * 0.78);

  if (type.category === 'pushbutton') buildPushbutton(group, control, width, height);
  else if (type.category === 'rocker') buildRocker(group, control, width, height);
  else if (type.category === 'toggle' || type.category === 'guarded-toggle') buildToggle(group, control, width, height, type.category === 'guarded-toggle');
  else if (type.category === 'rotary-selector' || type.category === 'rotary-encoder') buildRotary(group, control, width, height);
  else if (type.category === 'display') buildDisplay(group, control, width, height);
  else if (type.category === 'lamp') buildLamp(group, control, width, height);
  else if (type.category === 'push-pull') buildPushPull(group, control, width, height);
  else if (type.category === 'keypad') buildKeypad(group, control, width, height);
  else if (type.category === 'panel-hardware') buildPanelFastener(group, width, height);
  else buildPushbutton(group, control, width, height);

  group.traverse((object) => {
    object.userData.controlId = control.id;
    object.userData.controlData = control;
  });
  applyControlState(group, control);
  return group;
}

function buildPushbutton(group, control, width, height) {
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), material(MATERIALS.bezel));
  bezel.position.z = 0.02;
  group.add(bezel);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, height * 0.76, 0.08), material(MATERIALS.black));
  cap.name = 'cap';
  cap.position.z = 0.08;
  group.add(cap);
  addLabel(group, [control.labels?.top, control.labels?.bottom].filter(Boolean), width * 0.7, height * 0.5, 0.13);
}

function buildRocker(group, control, width, height) {
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.055), material(MATERIALS.bezel));
  bezel.position.z = 0.025;
  group.add(bezel);
  const paddle = new THREE.Group();
  paddle.name = 'rocker_paddle';
  paddle.position.z = 0.085;
  const face = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, height * 0.78, 0.055), material(MATERIALS.black));
  paddle.add(face);
  group.add(paddle);
  addLabel(group, [control.labels?.face || control.labels?.top || 'MODE'], width * 0.68, height * 0.28, 0.13);
}

function buildToggle(group, control, width, height, guarded) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.22, width * 0.22, 0.05, 24), material(MATERIALS.metal));
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.04;
  group.add(base);
  const lever = new THREE.Group();
  lever.name = 'lever';
  lever.rotation.x = Math.PI / 2;
  lever.position.z = 0.06;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.38, 12), material(MATERIALS.metal));
  shaft.position.y = 0.18;
  lever.add(shaft);
  group.add(lever);
  if (guarded) {
    const guard = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, height * 0.9, 0.035), material({ color: 0x7a1d1a, roughness: 0.45, metalness: 0.55 }));
    guard.name = 'guard';
    guard.position.z = 0.1;
    group.add(guard);
  }
}

function buildRotary(group, control, width, height) {
  const radius = Math.min(width, height) * 0.3;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.25, radius * 1.25, 0.06, 36), material(MATERIALS.bezel));
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.04;
  group.add(base);
  const pivot = new THREE.Group();
  pivot.name = 'knob_pivot';
  pivot.position.z = 0.12;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, 0.16, 36), material(MATERIALS.rubber));
  knob.rotation.x = Math.PI / 2;
  pivot.add(knob);
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.18, radius * 1.35, 0.018), material(MATERIALS.metal));
  pointer.position.set(0, radius * 0.28, 0.09);
  pivot.add(pointer);
  group.add(pivot);
  addLabel(group, [control.labels?.dial || control.labels?.top || 'SEL'], width * 0.75, height * 0.16, 0.08, -height * 0.36);
}

function buildDisplay(group, control, width, height) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), material(MATERIALS.bezel));
  frame.position.z = 0.04;
  group.add(frame);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, height * 0.62, 0.035), material({ ...MATERIALS.glass, emissive: 0x173028, emissiveIntensity: 0.35 }));
  screen.position.z = 0.08;
  group.add(screen);
  addLabel(group, [control.labels?.text || '000'], width * 0.75, height * 0.42, 0.12);
}

function buildLamp(group, control, width, height) {
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.18, width * 0.18, 0.04, 24), material({ color: 0x173028, emissive: EMISSIVE.green, emissiveIntensity: 0.8 }));
  lens.name = 'lens';
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.08;
  group.add(lens);
  addLabel(group, [control.labels?.caption || 'OK'], width * 0.75, height * 0.2, 0.07, -height * 0.3);
}

function buildPushPull(group, control, width, height) {
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.18, width * 0.23, 0.16, 28), material(MATERIALS.rubber));
  knob.name = 'knob';
  knob.rotation.x = Math.PI / 2;
  knob.position.z = 0.11;
  group.add(knob);
  addLabel(group, [control.labels?.caption || 'PULL'], width * 0.75, height * 0.2, 0.07, -height * 0.3);
}

function buildKeypad(group, control, width, height) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.05), material(MATERIALS.bezel));
  frame.position.z = 0.03;
  group.add(frame);
  const labels = String(control.labels?.['per-key'] || '1 2 3 4 5 6 7 8 9 CLR 0 ENT').split(/\s+/);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const key = new THREE.Mesh(new THREE.BoxGeometry(width / 3 * 0.7, height / 4 * 0.65, 0.04), material(MATERIALS.black));
      key.position.set(-width / 2 + (col + 0.5) * width / 3, height / 2 - (row + 0.5) * height / 4, 0.08);
      group.add(key);
      addLabel(group, [labels[row * 3 + col] || ''], width / 3 * 0.5, height / 4 * 0.38, 0.11, key.position.y, key.position.x);
    }
  }
}

function buildPanelFastener(group, width, height) {
  const radius = Math.min(width, height) * 0.22;
  addScrew(group, 0, 0, 0.08, radius);
}

function applyControlState(group, control) {
  const state = control.state || 'off';
  group.traverse((object) => {
    if (object.name === 'cap') {
      object.position.z = state === 'pressed' || state === 'latched' ? 0.045 : 0.08;
      if (object.material?.emissive) {
        const color = state === 'lit-green' ? EMISSIVE.green : state === 'lit-amber' ? EMISSIVE.amber : state === 'lit-red' ? EMISSIVE.red : 0x000000;
        object.material.emissive.setHex(color);
        object.material.emissiveIntensity = color ? 0.75 : 0;
      }
    }
    if (object.name === 'rocker_paddle') object.rotation.x = state === 'up' ? -0.22 : state === 'down' ? 0.22 : 0;
    if (object.name === 'lever') object.rotation.x = state === 'up' || state === 'switch-up' ? Math.PI / 2 - 0.44 : state === 'down' || state === 'switch-down' ? Math.PI / 2 + 0.44 : Math.PI / 2;
    if (object.name === 'guard') object.visible = !String(state).includes('open');
    if (object.name === 'knob_pivot') {
      const n = Number(String(state).split(':')[1] || 0);
      object.rotation.z = Number.isFinite(n) ? n * 0.55 : 0;
    }
    if (object.name === 'knob' && control.type === 'BS-010') object.position.z = state === 'out' ? 0.18 : 0.11;
    if (object.name === 'lens' && object.material?.emissive) {
      const lit = state === 'lit' || state === 'blink';
      object.material.emissive.setHex(lit ? EMISSIVE.green : 0x000000);
      object.material.emissiveIntensity = lit ? 1.2 : 0.1;
    }
  });
}

function cycleControl(group, control) {
  const current = control.state || 'off';
  if (control.type === 'BS-001' || control.type === 'BS-002') {
    const states = ['off', 'lit-green', 'lit-amber', 'lit-red'];
    control.state = states[(states.indexOf(current) + 1 + states.length) % states.length];
  } else if (control.type === 'BS-003' || control.type === 'BS-004') {
    const states = ['down', 'center', 'up'];
    control.state = states[(states.indexOf(current) + 1 + states.length) % states.length];
  } else if (control.type === 'BS-005') {
    const states = ['guard-closed', 'guard-open', 'switch-up', 'switch-down'];
    control.state = states[(states.indexOf(current) + 1 + states.length) % states.length];
  } else if (control.type === 'BS-006') {
    const value = Number(String(current).split(':')[1] || 0);
    control.state = `detent:${(value + 1) % 6}`;
  } else if (control.type === 'BS-007') {
    const value = Number(String(current).split(':')[1] || 0);
    control.state = `value:${value + 1}`;
  } else if (control.type === 'BS-009') {
    control.state = current === 'lit' ? 'off' : 'lit';
  } else if (control.type === 'BS-010') {
    control.state = current === 'out' ? 'in' : 'out';
  } else if (control.type === 'BS-011') {
    const states = ['off', 'pressed', 'lit'];
    control.state = states[(states.indexOf(current) + 1 + states.length) % states.length];
  } else if (control.type === 'BS-013') {
    control.state = current === 'removed' ? 'installed' : 'removed';
  }
  applyControlState(group, control);
}

function findControlRoot(object) {
  let current = object;
  while (current) {
    if (current.userData?.kind === 'control') return current;
    current = current.parent;
  }
  return null;
}

function dispatch(control, eventName, endpointHandlers, payload) {
  const endpoint = control.endpoints?.[eventName];
  if (endpoint && endpointHandlers[endpoint]) {
    endpointHandlers[endpoint]({ control, eventName, ...payload });
  }
}

function dispatchInteraction(control, previousState, endpointHandlers, payload) {
  if (control.type === 'BS-001' || control.type === 'BS-002') {
    dispatch(control, 'onToggle', endpointHandlers, payload);
  } else if (control.type === 'BS-003' || control.type === 'BS-004') {
    dispatch(control, 'onSelect', endpointHandlers, payload);
  } else if (control.type === 'BS-005') {
    const guardChanged = String(control.state).startsWith('guard-');
    dispatch(control, guardChanged ? 'onGuardChanged' : 'onSelect', endpointHandlers, payload);
  } else if (control.type === 'BS-006') {
    dispatch(control, 'onRotate', endpointHandlers, payload);
    dispatch(control, 'onSelect', endpointHandlers, payload);
  } else if (control.type === 'BS-007') {
    dispatch(control, 'onRotate', endpointHandlers, payload);
    dispatch(control, 'onValueChanged', endpointHandlers, payload);
  } else if (control.type === 'BS-010') {
    dispatch(control, control.state === 'out' ? 'onPull' : 'onPush', endpointHandlers, payload);
  } else if (control.type === 'BS-011') {
    dispatch(control, 'onKeyPress', endpointHandlers, payload);
  } else if (control.type === 'BS-013') {
    dispatch(control, control.state === 'removed' ? 'onRemove' : 'onInstall', endpointHandlers, payload);
  }
}

function addPanelScrews(group, width, height) {
  const inset = 0.16;
  for (const [x, y] of [
    [-width / 2 + inset, -height / 2 + inset],
    [width / 2 - inset, -height / 2 + inset],
    [-width / 2 + inset, height / 2 - inset],
    [width / 2 - inset, height / 2 - inset],
  ]) addScrew(group, x, y, 0.04);
}

function addScrew(group, x, y, z, radius = 0.045) {
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.022, 20), material(MATERIALS.screw));
  screw.rotation.x = Math.PI / 2;
  screw.position.set(x, y, z);
  group.add(screw);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.35, radius * 0.22, 0.006), material(MATERIALS.black));
  slot.position.set(x, y, z + 0.013);
  group.add(slot);
}

function addLabel(group, lines, width, height, z, y = 0, x = 0) {
  const texture = createTextTexture(lines.filter(Boolean));
  if (!texture) return;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
  label.position.set(x, y, z);
  group.add(label);
}

function createTextTexture(lines) {
  if (typeof document === 'undefined' || !lines.length) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f2efe4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${lines.length > 1 ? 52 : 72}px ui-monospace, monospace`;
  const step = canvas.height / (lines.length + 1);
  lines.forEach((line, index) => ctx.fillText(line, canvas.width / 2, step * (index + 1), canvas.width * 0.9));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function getControlCenter(section, control) {
  const cellSize = getCellSize(section);
  return {
    x: section.bounds.x + (control.cell.col + control.cell.w / 2) * cellSize.w,
    y: section.bounds.y + (control.cell.row + control.cell.h / 2) * cellSize.h,
  };
}

function getCellSize(section) {
  return {
    w: section.bounds.w / Math.max(1, section.grid.cols),
    h: section.bounds.h / Math.max(1, section.grid.rows),
  };
}

function material(options) {
  return new THREE.MeshStandardMaterial(options);
}

function useThree(three) {
  if (three) THREE = three;
  if (!THREE && globalThis.THREE) THREE = globalThis.THREE;
  if (!THREE) {
    throw new Error('Cockpit panel runtime requires Three.js. Pass { THREE } to createCockpitPanel/createCockpitRuntime.');
  }
  return THREE;
}
