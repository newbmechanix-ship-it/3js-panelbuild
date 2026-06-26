import * as THREE from 'three';

const MATERIALS = {
  panel: new THREE.MeshStandardMaterial({ color: 0x4d4f4a, roughness: 0.78, metalness: 0.42 }),
  panelDark: new THREE.MeshStandardMaterial({ color: 0x24282a, roughness: 0.7, metalness: 0.35 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.66, metalness: 0.55 }),
  black: new THREE.MeshStandardMaterial({ color: 0x0b0d0f, roughness: 0.58, metalness: 0.18 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x161515, roughness: 0.88, metalness: 0.06 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x6f7068, roughness: 0.5, metalness: 0.72 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb08b4b, roughness: 0.4, metalness: 0.68 }),
  screw: new THREE.MeshStandardMaterial({ color: 0x262523, roughness: 0.48, metalness: 0.82 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x102524,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.74,
  }),
};

const EMISSIVE_COLORS = {
  green: 0x6dfbb0,
  amber: 0xffc454,
  red: 0xff4d3b,
  cyan: 0x7edcff,
};

let divisionPanelTemplate = null;
let divisionPanelTemplateMetrics = null;

export function setDivisionPanelTemplate(template) {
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

export function createPanelPlate(width, height, thickness = 0.12) {
  const group = new THREE.Group();
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, thickness),
    MATERIALS.panel.clone()
  );
  plate.name = 'panel_plate';
  plate.position.z = -thickness * 0.5;
  plate.castShadow = true;
  plate.receiveShadow = true;
  group.add(plate);

  const lip = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.1, height + 0.1, 0.045),
    MATERIALS.panelDark.clone()
  );
  lip.name = 'panel_back_lip';
  lip.position.z = -thickness - 0.03;
  lip.receiveShadow = true;
  group.add(lip);

  return { group, plate };
}

export function createGridLines(panel) {
  const points = [];
  const pushLine = (x1, y1, x2, y2, z = 0.012) => {
    points.push(x1, y1, z, x2, y2, z);
  };

  for (const section of panel.sections) {
    const { x, y, w, h } = section.bounds;
    pushLine(x, y, x + w, y);
    pushLine(x + w, y, x + w, y + h);
    pushLine(x + w, y + h, x, y + h);
    pushLine(x, y + h, x, y);

    const cols = Math.max(1, section.grid.cols);
    const rows = Math.max(1, section.grid.rows);
    for (let col = 1; col < cols; col++) {
      const gx = x + (w * col) / cols;
      pushLine(gx, y, gx, y + h, 0.016);
    }
    for (let row = 1; row < rows; row++) {
      const gy = y + (h * row) / rows;
      pushLine(x, gy, x + w, gy, 0.016);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const lines = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: 0x7f8b8c, transparent: true, opacity: 0.34 })
  );
  lines.name = 'editor_grid_lines';
  lines.userData.editorOnly = true;
  return lines;
}

export function createPanelFasteners(width, height) {
  const group = new THREE.Group();
  group.name = 'panel_fasteners';
  const positions = [
    [-width / 2 + 0.16, -height / 2 + 0.16],
    [width / 2 - 0.16, -height / 2 + 0.16],
    [-width / 2 + 0.16, height / 2 - 0.16],
    [width / 2 - 0.16, height / 2 - 0.16],
  ];
  for (const [x, y] of positions) {
    const screw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.035, 20),
      MATERIALS.screw.clone()
    );
    screw.name = 'panel_fastener';
    screw.rotation.x = Math.PI / 2;
    screw.position.set(x, y, 0.035);
    group.add(screw);

    const slot = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.012, 0.008),
      MATERIALS.metal.clone()
    );
    slot.name = 'panel_fastener_slot';
    slot.position.set(x, y, 0.057);
    slot.rotation.z = (x + y > 0 ? 1 : -1) * 0.45;
    group.add(slot);
  }
  return group;
}

export function createPhysicalDivisions(panel, draftDivision = null, selectedDivisionId = null) {
  const group = new THREE.Group();
  group.name = 'physical_divisions';
  const divisions = [...(panel.divisions || panel.dividers || [])];
  if (draftDivision && draftDivision.panelId === panel.id) divisions.push(draftDivision);

  for (const division of divisions) {
    const bounds = division.bounds || boundsFromLegacyDivider(division);
    if (!bounds || bounds.w < 0.08 || bounds.h < 0.08) continue;

    const selected = division.id === selectedDivisionId;
    group.add(createDivisionVisual(panel.id, division, bounds, selected));
  }

  return group;
}

function createDivisionVisual(panelId, division, bounds, selected) {
  if (divisionPanelTemplate && divisionPanelTemplateMetrics) {
    return createTemplateDivisionVisual(panelId, division, bounds, selected);
  }
  return createProceduralDivisionVisual(panelId, division, bounds, selected);
}

function createTemplateDivisionVisual(panelId, division, bounds, selected) {
  const group = new THREE.Group();
  group.name = `division_${division.id}_glb`;
  applyDivisionUserData(group, panelId, division);

  const height = division.height || 0.05;
  const baseZ = 0.018;
  const centerX = bounds.x + bounds.w / 2;
  const centerY = bounds.y + bounds.h / 2;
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
    object.material = cloneDivisionMaterial(object.material, selected, !!division.draft);
    object.castShadow = true;
    object.receiveShadow = true;
    applyDivisionUserData(object, panelId, division);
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
  fitted.position.set(centerX, centerY, baseZ + height / 2);
  applyDivisionUserData(fitted, panelId, division);
  fitted.add(clone);
  group.add(fitted);

  for (const screwPart of divisionPanelTemplateMetrics.screws || []) {
    group.add(createConstantDivisionScrew(panelId, division, bounds, screwPart, selected, !!division.draft, baseZ + height));
  }
  return group;
}

function createConstantDivisionScrew(panelId, division, bounds, screwPart, selected, draft, topZ) {
  const screw = screwPart.source.clone(false);
  screw.name = `division_${division.id}_${screwPart.source.name}`;
  screw.position.set(0, 0, 0);
  screw.rotation.copy(screwPart.source.rotation);
  screw.scale.copy(screwPart.source.scale);
  screw.material = cloneDivisionMaterial(screwPart.source.material, selected, draft);
  screw.castShadow = true;
  screw.receiveShadow = true;
  applyDivisionUserData(screw, panelId, division);

  const holder = new THREE.Group();
  holder.name = `${screw.name}_constant_size`;
  holder.position.set(
    bounds.x + bounds.w / 2 + screwPart.offsetX * bounds.w,
    bounds.y + bounds.h / 2 + screwPart.offsetY * bounds.h,
    topZ + Math.max(0.004, screwPart.size.y / 2)
  );
  holder.rotation.x = Math.PI / 2;
  applyDivisionUserData(holder, panelId, division);
  holder.add(screw);
  return holder;
}

function isDivisionScrewMesh(object) {
  return object.name.toLowerCase().startsWith('cylinder');
}

function createProceduralDivisionVisual(panelId, division, bounds, selected) {
  const group = new THREE.Group();
  group.name = `division_${division.id}_procedural`;
  applyDivisionUserData(group, panelId, division);

  const height = division.height || 0.05;
  const border = division.border || 0.045;
  const centerX = bounds.x + bounds.w / 2;
  const centerY = bounds.y + bounds.h / 2;
  const baseZ = 0.018;

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bounds.w, bounds.h, height),
    new THREE.MeshStandardMaterial({
      color: selected ? 0x8d7550 : (division.draft ? 0x607376 : 0x505147),
      roughness: 0.74,
      metalness: 0.34,
      emissive: selected ? 0x2c210d : (division.draft ? 0x103036 : 0x000000),
      emissiveIntensity: selected || division.draft ? 0.35 : 0,
    })
  );
  plate.name = `division_${division.id}_plate`;
  plate.position.set(centerX, centerY, baseZ + height / 2);
  plate.castShadow = true;
  plate.receiveShadow = true;
  applyDivisionUserData(plate, panelId, division);
  group.add(plate);

  const edgeZ = baseZ + height + 0.016;
  const edgeMat = new THREE.MeshStandardMaterial({
    color: selected ? 0xf0c477 : 0xd5c3a2,
    roughness: 0.52,
    metalness: 0.28,
    emissive: selected ? 0x3d2a08 : 0x000000,
    emissiveIntensity: selected ? 0.35 : 0,
  });
  addDivisionRail(group, panelId, division, centerX, bounds.y + bounds.h - border / 2, bounds.w, border, edgeZ, edgeMat);
  addDivisionRail(group, panelId, division, centerX, bounds.y + border / 2, bounds.w, border, edgeZ, edgeMat);
  addDivisionRail(group, panelId, division, bounds.x + border / 2, centerY, border, bounds.h, edgeZ, edgeMat);
  addDivisionRail(group, panelId, division, bounds.x + bounds.w - border / 2, centerY, border, bounds.h, edgeZ, edgeMat);

  const screwInset = Math.max(border * 1.25, 0.08);
  const screwPoints = [
    [bounds.x + screwInset, bounds.y + screwInset],
    [bounds.x + bounds.w - screwInset, bounds.y + screwInset],
    [bounds.x + screwInset, bounds.y + bounds.h - screwInset],
    [bounds.x + bounds.w - screwInset, bounds.y + bounds.h - screwInset],
  ];
  if (bounds.w > 1.2) {
    screwPoints.push([centerX, bounds.y + screwInset], [centerX, bounds.y + bounds.h - screwInset]);
  }
  if (bounds.h > 1.2) {
    screwPoints.push([bounds.x + screwInset, centerY], [bounds.x + bounds.w - screwInset, centerY]);
  }
  for (const [x, y] of screwPoints) {
    addDivisionScrew(group, panelId, division, x, y, edgeZ + 0.016);
  }
  return group;
}

function cloneDivisionMaterial(source, selected, draft) {
  if (Array.isArray(source)) return source.map((material) => cloneDivisionMaterial(material, selected, draft));
  const material = source?.clone ? source.clone() : MATERIALS.panel.clone();
  if (material.color && selected) material.color.lerp(new THREE.Color(0xf0c477), 0.28);
  if (material.color && draft) material.color.lerp(new THREE.Color(0x67a7ad), 0.28);
  if ('emissive' in material) {
    material.emissive = new THREE.Color(selected ? 0x3d2a08 : (draft ? 0x103036 : 0x000000));
    material.emissiveIntensity = selected || draft ? 0.35 : 0;
  }
  return material;
}

function addDivisionRail(group, panelId, division, x, y, width, height, z, material) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.022), material.clone());
  rail.name = `division_${division.id}_border`;
  rail.position.set(x, y, z);
  rail.castShadow = true;
  rail.receiveShadow = true;
  applyDivisionUserData(rail, panelId, division);
  group.add(rail);
}

function addDivisionScrew(group, panelId, division, x, y, z) {
  const screw = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.022, 20),
    MATERIALS.screw.clone()
  );
  screw.name = `division_${division.id}_screw`;
  screw.rotation.x = Math.PI / 2;
  screw.position.set(x, y, z);
  screw.castShadow = true;
  screw.receiveShadow = true;
  applyDivisionUserData(screw, panelId, division);
  group.add(screw);

  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(0.067, 0.012, 0.008),
    MATERIALS.metal.clone()
  );
  slot.name = `division_${division.id}_screw_slot`;
  slot.position.set(x, y, z + 0.015);
  slot.rotation.z = (x + y > 0 ? 1 : -1) * 0.45;
  applyDivisionUserData(slot, panelId, division);
  group.add(slot);
}

function applyDivisionUserData(object, panelId, division) {
  object.userData.kind = 'division';
  object.userData.panelId = panelId;
  object.userData.divisionId = division.id;
  object.userData.editorDraft = !!division.draft;
}

function boundsFromLegacyDivider(divider) {
  const points = divider.points || [];
  if (!points.length) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(0.18, maxX - minX),
    h: Math.max(0.18, maxY - minY),
  };
}

export function createControlMesh(type, instance, cellSize) {
  const group = new THREE.Group();
  group.name = `control_${instance.id}`;
  group.userData.kind = 'control';
  group.userData.controlId = instance.id;
  group.userData.typeId = type.id;
  group.userData.category = type.category;
  group.userData.state = instance.state || type.states[0] || 'off';
  group.userData.parts = {};

  const width = Math.max(0.22, cellSize.w * instance.cell.w * 0.78);
  const height = Math.max(0.22, cellSize.h * instance.cell.h * 0.78);

  if (type.category === 'pushbutton') buildPushButton(group, type, instance, width, height);
  else if (type.category === 'rocker') buildRocker(group, instance, width, height);
  else if (type.category === 'toggle') buildToggle(group, instance, width, height);
  else if (type.category === 'guarded-toggle') buildGuardedToggle(group, instance, width, height);
  else if (type.category === 'rotary-selector') buildRotary(group, instance, width, height, true);
  else if (type.category === 'rotary-encoder') buildRotary(group, instance, width, height, false);
  else if (type.category === 'display') buildDisplay(group, instance, width, height);
  else if (type.category === 'lamp') buildLamp(group, instance, width, height);
  else if (type.category === 'push-pull') buildPushPull(group, instance, width, height);
  else if (type.category === 'keypad') buildKeypad(group, instance, width, height);
  else buildFastenerControl(group, width, height);

  group.traverse((child) => {
    child.userData.controlId = instance.id;
    child.userData.typeId = type.id;
  });
  applyControlState(group, type, instance);
  return group;
}

export function applyControlState(group, type, instance) {
  const state = instance.state || type.states[0] || 'off';
  group.userData.state = state;
  const parts = group.userData.parts || {};

  if (type.category === 'pushbutton') {
    const color = getLampColor(state);
    const pressed = state === 'pressed' || state === 'latched';
    if (parts.cap) parts.cap.userData.targetZ = pressed ? 0.045 : 0.075;
    if (parts.face) {
      parts.face.material.emissive.setHex(color || 0x000000);
      parts.face.material.emissiveIntensity = color ? 1.6 : 0.06;
      parts.face.material.color.setHex(color || 0x111820);
    }
  }

  if (type.category === 'rocker' && parts.rocker) {
    parts.rocker.userData.targetRotationX = state === 'up' ? -0.22 : state === 'down' ? 0.22 : 0;
  }

  if (type.category === 'toggle' && parts.leverPivot) {
    parts.leverPivot.userData.targetRotationX = state === 'up' ? Math.PI / 2 - 0.46 : state === 'down' ? Math.PI / 2 + 0.46 : Math.PI / 2;
  }

  if (type.category === 'guarded-toggle') {
    if (parts.guard) parts.guard.userData.targetRotationX = state === 'guard-open' || state === 'switch-up' ? -1.45 : 0;
    if (parts.leverPivot) parts.leverPivot.userData.targetRotationX = state === 'switch-up' ? Math.PI / 2 - 0.42 : Math.PI / 2 + 0.42;
  }

  if ((type.category === 'rotary-selector' || type.category === 'rotary-encoder') && parts.knobPivot) {
    const index = getStateNumber(state, type.category === 'rotary-selector' ? 'detent' : 'value');
    parts.knobPivot.userData.targetRotationZ = type.category === 'rotary-selector'
      ? index * (Math.PI * 2 / 6)
      : index * 0.22;
  }

  if (type.category === 'lamp' && parts.lens) {
    const lit = state === 'lit' || state === 'blink';
    parts.lens.material.emissive.setHex(lit ? EMISSIVE_COLORS.green : 0x000000);
    parts.lens.material.emissiveIntensity = lit ? 1.8 : 0.08;
    parts.lens.material.color.setHex(lit ? EMISSIVE_COLORS.green : 0x173028);
  }

  if (type.category === 'push-pull' && parts.knob) {
    parts.knob.userData.targetZ = state === 'out' ? 0.2 : 0.105;
  }

}

export function pulseControl(group, type, instance) {
  const parts = group.userData.parts || {};
  if (parts.cap) {
    parts.cap.userData.pulse = 1;
    parts.cap.userData.targetZ = 0.035;
  }
  if (type.category === 'keypad') {
    const key = parts.keys?.[0];
    if (key) key.userData.pulse = 1;
  }
  cycleControlState(type, instance);
  applyControlState(group, type, instance);
}

export function cycleControlState(type, instance) {
  if (type.category === 'pushbutton') {
    const sequence = ['off', 'lit-green', 'lit-amber', 'lit-red'];
    instance.state = sequence[(sequence.indexOf(instance.state) + 1 + sequence.length) % sequence.length];
    return;
  }
  if (type.category === 'rocker' || type.category === 'toggle') {
    const sequence = type.category === 'rocker' ? ['down', 'center', 'up'] : ['down', 'center', 'up'];
    instance.state = sequence[(sequence.indexOf(instance.state) + 1 + sequence.length) % sequence.length];
    return;
  }
  if (type.category === 'guarded-toggle') {
    const sequence = ['guard-closed', 'guard-open', 'switch-up', 'switch-down'];
    instance.state = sequence[(sequence.indexOf(instance.state) + 1 + sequence.length) % sequence.length];
    return;
  }
  if (type.category === 'rotary-selector') {
    const current = getStateNumber(instance.state, 'detent');
    instance.state = `detent:${(current + 1) % 6}`;
    return;
  }
  if (type.category === 'rotary-encoder') {
    const current = getStateNumber(instance.state, 'value');
    instance.state = `value:${current + 1}`;
    return;
  }
  if (type.category === 'lamp') {
    instance.state = instance.state === 'lit' ? 'off' : 'lit';
    return;
  }
  if (type.category === 'push-pull') {
    instance.state = instance.state === 'out' ? 'in' : 'out';
    return;
  }
}

export function updateControlAnimations(root, delta) {
  const smoothing = 1 - Math.pow(0.001, delta);
  root.traverse((object) => {
    if (typeof object.userData.targetZ === 'number') {
      object.position.z += (object.userData.targetZ - object.position.z) * smoothing;
    }
    if (typeof object.userData.targetX === 'number') {
      object.position.x += (object.userData.targetX - object.position.x) * smoothing;
    }
    if (typeof object.userData.targetRotationX === 'number') {
      object.rotation.x += (object.userData.targetRotationX - object.rotation.x) * smoothing;
    }
    if (typeof object.userData.targetRotationZ === 'number') {
      object.rotation.z += (object.userData.targetRotationZ - object.rotation.z) * smoothing;
    }
    if (object.userData.pulse) {
      object.userData.pulse = Math.max(0, object.userData.pulse - delta * 8);
      if (object.userData.pulse === 0 && object.userData.defaultZ !== undefined) {
        object.userData.targetZ = object.userData.defaultZ;
      }
    }
  });
}

function buildPushButton(group, type, instance, width, height) {
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), MATERIALS.bezel.clone());
  bezel.name = 'bezel';
  bezel.position.z = 0.035;
  group.add(bezel);

  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.78, height * 0.76, 0.09),
    MATERIALS.black.clone()
  );
  cap.name = 'cap';
  cap.position.z = 0.075;
  cap.userData.defaultZ = cap.position.z;
  group.userData.parts.cap = cap;
  group.add(cap);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.68, height * 0.58),
    new THREE.MeshStandardMaterial({
      color: 0x111820,
      emissive: 0x000000,
      emissiveIntensity: 0.08,
      roughness: 0.42,
      metalness: 0.1,
    })
  );
  face.name = 'lamp_face';
  face.position.z = 0.125;
  group.userData.parts.face = face;
  group.add(face);

  const labelText = [instance.labels.top || '', instance.labels.bottom || ''].filter(Boolean);
  const label = createTextPlane(width * 0.66, height * 0.52, labelText, { textColor: '#f3f5ec' });
  label.name = 'label';
  label.position.z = 0.132;
  group.add(label);
}

function buildRocker(group, instance, width, height) {
  const base = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.05), MATERIALS.bezel.clone());
  base.name = 'rocker_bezel';
  base.position.z = 0.03;
  group.add(base);

  const rocker = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, height * 0.78, 0.08), MATERIALS.black.clone());
  rocker.name = 'rocker';
  rocker.position.z = 0.08;
  group.userData.parts.rocker = rocker;
  group.add(rocker);

  const label = createTextPlane(width * 0.6, height * 0.28, [instance.labels.face || 'MODE'], { textColor: '#dbe4d8' });
  label.name = 'rocker_label';
  label.position.z = 0.125;
  group.add(label);
}

function buildToggle(group, instance, width, height) {
  addToggleBase(group, width, height);
  const pivot = createLeverPivot(0.42);
  pivot.name = 'lever';
  group.userData.parts.leverPivot = pivot;
  group.add(pivot);
  addTopBottomLabels(group, instance, width, height);
}

function buildGuardedToggle(group, instance, width, height) {
  addToggleBase(group, width, height);
  const pivot = createLeverPivot(0.38);
  pivot.name = 'guarded_lever';
  group.userData.parts.leverPivot = pivot;
  group.add(pivot);

  const guard = new THREE.Group();
  guard.name = 'guard';
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x7a1d1a, roughness: 0.45, metalness: 0.55 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.04, 0.045), frameMat.clone());
  top.position.set(0, height * 0.28, 0.16);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.04, height * 0.62, 0.045), frameMat.clone());
  left.position.set(-width * 0.38, 0, 0.16);
  const right = left.clone();
  right.position.x = width * 0.38;
  guard.add(top, left, right);
  guard.position.set(0, -height * 0.32, 0.05);
  group.userData.parts.guard = guard;
  group.add(guard);
  addTopBottomLabels(group, instance, width, height);
}

function buildRotary(group, instance, width, height, large) {
  const radius = Math.min(width, height) * (large ? 0.31 : 0.24);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.25, radius * 1.25, 0.06, 36), MATERIALS.bezel.clone());
  base.name = 'rotary_bezel';
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.035;
  group.add(base);

  const knobPivot = new THREE.Group();
  knobPivot.name = 'knob_pivot';
  knobPivot.position.z = 0.12;
  group.userData.parts.knobPivot = knobPivot;
  group.add(knobPivot);

  const knob = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, 0.16, 40), MATERIALS.rubber.clone());
  knob.name = 'knob';
  knob.rotation.x = Math.PI / 2;
  group.userData.parts.knob = knob;
  knobPivot.add(knob);

  const pointer = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.18, radius * 1.35, 0.018), MATERIALS.metal.clone());
  pointer.name = 'knob_pointer';
  pointer.position.set(0, radius * 0.28, 0.09);
  knobPivot.add(pointer);

  const label = createTextPlane(width * 0.76, height * 0.16, [instance.labels.dial || instance.labels.top || 'SELECT'], {
    textColor: '#ece2c8',
  });
  label.name = 'rotary_label';
  label.position.set(0, -height * 0.36, 0.08);
  group.add(label);
}

function buildDisplay(group, instance, width, height) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), MATERIALS.bezel.clone());
  frame.name = 'display_frame';
  frame.position.z = 0.035;
  group.add(frame);

  const screen = new THREE.Mesh(new THREE.BoxGeometry(width * 0.82, height * 0.62, 0.035), MATERIALS.glass.clone());
  screen.name = 'display_glass';
  screen.position.z = 0.075;
  group.add(screen);

  const text = instance.labels.text || '12010';
  const digits = createTextPlane(width * 0.76, height * 0.46, [text], {
    textColor: '#9dffd5',
    fontSize: 76,
    glow: true,
    background: 'rgba(9, 28, 25, 0.92)',
  });
  digits.name = 'display_text';
  digits.position.z = 0.1;
  group.add(digits);

  if (instance.labels.caption) {
    const cap = createTextPlane(width * 0.8, height * 0.16, [instance.labels.caption], { textColor: '#d6d0ba' });
    cap.name = 'display_caption';
    cap.position.set(0, height * 0.42, 0.07);
    group.add(cap);
  }
}

function buildLamp(group, instance, width, height) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.22, width * 0.22, 0.045, 28), MATERIALS.bezel.clone());
  base.name = 'lamp_bezel';
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.035;
  group.add(base);

  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(width * 0.15, width * 0.15, 0.035, 28),
    new THREE.MeshStandardMaterial({ color: 0x173028, emissive: 0x000000, roughness: 0.22, metalness: 0.04 })
  );
  lens.name = 'lens';
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.078;
  group.userData.parts.lens = lens;
  group.add(lens);

  const label = createTextPlane(width * 0.74, height * 0.22, [instance.labels.caption || 'OK'], { textColor: '#d8d6c8' });
  label.name = 'lamp_label';
  label.position.set(0, -height * 0.31, 0.065);
  group.add(label);
}

function buildPushPull(group, instance, width, height) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.2, width * 0.2, 0.05, 30), MATERIALS.metal.clone());
  base.name = 'push_pull_socket';
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.035;
  group.add(base);

  const knob = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.18, width * 0.23, 0.17, 30), MATERIALS.rubber.clone());
  knob.name = 'knob';
  knob.rotation.x = Math.PI / 2;
  knob.position.z = 0.105;
  knob.userData.defaultZ = knob.position.z;
  group.userData.parts.knob = knob;
  group.add(knob);

  const label = createTextPlane(width * 0.8, height * 0.2, [instance.labels.caption || 'PULL'], { textColor: '#eadfc4' });
  label.name = 'push_pull_label';
  label.position.set(0, -height * 0.34, 0.06);
  group.add(label);
}

function buildKeypad(group, instance, width, height) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.055), MATERIALS.bezel.clone());
  frame.name = 'keypad_frame';
  frame.position.z = 0.03;
  group.add(frame);

  const labels = (instance.labels['per-key'] || '').split(/\s+/).filter(Boolean);
  const keys = [];
  const cols = 3;
  const rows = 4;
  const keyW = width / cols * 0.72;
  const keyH = height / rows * 0.68;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = row * cols + col;
      const key = new THREE.Mesh(new THREE.BoxGeometry(keyW, keyH, 0.05), MATERIALS.black.clone());
      key.name = `key_${idx}`;
      key.position.set(
        -width / 2 + (col + 0.5) * width / cols,
        height / 2 - (row + 0.5) * height / rows,
        0.075
      );
      key.userData.defaultZ = key.position.z;
      keys.push(key);
      group.add(key);
      const label = createTextPlane(keyW * 0.82, keyH * 0.55, [labels[idx] || String(idx + 1)], { textColor: '#e6e9dd' });
      label.name = `key_label_${idx}`;
      label.position.set(key.position.x, key.position.y, 0.106);
      group.add(label);
    }
  }
  group.userData.parts.keys = keys;
}

function buildFastenerControl(group, width) {
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.18, width * 0.18, 0.045, 24), MATERIALS.screw.clone());
  screw.name = 'screw';
  screw.rotation.x = Math.PI / 2;
  screw.position.z = 0.05;
  group.add(screw);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.28, width * 0.035, 0.01), MATERIALS.metal.clone());
  slot.name = 'screw_slot';
  slot.position.z = 0.078;
  group.add(slot);
}

function addToggleBase(group, width, height) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.18, width * 0.18, 0.055, 28), MATERIALS.metal.clone());
  base.name = 'toggle_base';
  base.rotation.x = Math.PI / 2;
  base.position.z = 0.04;
  group.add(base);
  const washer = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.26, width * 0.26, 0.026, 28), MATERIALS.bezel.clone());
  washer.name = 'toggle_washer';
  washer.rotation.x = Math.PI / 2;
  washer.position.z = 0.025;
  group.add(washer);
}

function createLeverPivot(length) {
  const pivot = new THREE.Group();
  pivot.rotation.x = Math.PI / 2;
  pivot.position.z = 0.065;

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.033, length, 14), MATERIALS.metal.clone());
  shaft.name = 'lever_shaft';
  shaft.position.y = length * 0.5;
  pivot.add(shaft);

  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 10), MATERIALS.rubber.clone());
  tip.name = 'lever_tip';
  tip.position.y = length;
  pivot.add(tip);
  return pivot;
}

function addTopBottomLabels(group, instance, width, height) {
  const top = instance.labels.top || '';
  const bottom = instance.labels.bottom || '';
  if (top) {
    const label = createTextPlane(width * 0.78, height * 0.16, [top], { textColor: '#e5dec8' });
    label.name = 'top_label';
    label.position.set(0, height * 0.34, 0.065);
    group.add(label);
  }
  if (bottom) {
    const label = createTextPlane(width * 0.78, height * 0.16, [bottom], { textColor: '#e5dec8' });
    label.name = 'bottom_label';
    label.position.set(0, -height * 0.34, 0.065);
    group.add(label);
  }
}

function createTextPlane(width, height, lines, options = {}) {
  const texture = createTextTexture(lines, options);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.userData.editorLabel = true;
  return mesh;
}

function createTextTexture(lines, options = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = options.textColor || '#f3f1e8';
  ctx.font = `800 ${options.fontSize || (lines.length > 1 ? 54 : 70)}px ui-monospace, Menlo, Consolas, monospace`;
  const step = canvas.height / (lines.length + 1);
  lines.forEach((line, index) => {
    if (options.glow) {
      ctx.shadowColor = options.textColor || '#9dffd5';
      ctx.shadowBlur = 22;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fillText(line, canvas.width / 2, step * (index + 1), canvas.width * 0.9);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function getLampColor(state) {
  if (state.includes('green')) return EMISSIVE_COLORS.green;
  if (state.includes('amber')) return EMISSIVE_COLORS.amber;
  if (state.includes('red')) return EMISSIVE_COLORS.red;
  return 0;
}

function getStateNumber(state, prefix) {
  if (!state || !state.startsWith(`${prefix}:`)) return 0;
  const value = Number(state.split(':')[1]);
  return Number.isFinite(value) ? value : 0;
}
