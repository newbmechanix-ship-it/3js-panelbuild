import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import './style.css';
import { CONTROL_CATALOG, getControlType } from './catalog.js';
import {
  applyControlState,
  createControlMesh,
  createGridLines,
  createPanelFasteners,
  createPanelPlate,
  createPhysicalDivisions,
  cycleControlState,
  pulseControl,
  setDivisionPanelTemplate,
  updateControlAnimations,
} from './controlMeshes.js';

const DIVISION_PANEL_MODEL_URL = '/models/cockpit_builder/division_panel.glb';
const DIVISION_PANEL_ASSET = {
  id: 'division_panel_glb',
  type: 'glb',
  path: DIVISION_PANEL_MODEL_URL,
  fit: 'stretch-to-bounds',
};

const KNOWN_MODELS = [
  { label: 'Division panel reference', url: '/models/cockpit_builder/division_panel.glb' },
];

const LIBRARY_KEY = 'machinehum.cockpitBuilder.panelLibrary.v1';

const els = {
  canvas: document.getElementById('builder-canvas'),
  status: document.getElementById('status-bar'),
  palette: document.getElementById('control-palette'),
  modelLibrary: document.getElementById('model-library'),
  loadLibraryModel: document.getElementById('load-library-model'),
  importGlb: document.getElementById('import-glb'),
  newPanel: document.getElementById('new-panel'),
  splitVertical: document.getElementById('split-vertical'),
  splitHorizontal: document.getElementById('split-horizontal'),
  dividerTool: document.getElementById('divider-tool'),
  resetDivisions: document.getElementById('reset-divisions'),
  deleteSelected: document.getElementById('delete-selected'),
  exportJson: document.getElementById('export-json'),
  exportModule: document.getElementById('export-module'),
  exportGlb: document.getElementById('export-glb'),
  saveExportFolder: document.getElementById('save-export-folder'),
  panelLibrary: document.getElementById('panel-library'),
  savePanelLibrary: document.getElementById('save-panel-library'),
  deletePanelLibrary: document.getElementById('delete-panel-library'),
  loadPanelLibrary: document.getElementById('load-panel-library'),
  selectionSummary: document.getElementById('selection-summary'),
  panelInspector: document.getElementById('panel-inspector'),
  controlInspector: document.getElementById('control-inspector'),
  modelInspector: document.getElementById('model-inspector'),
  panelName: document.getElementById('panel-name'),
  panelWidth: document.getElementById('panel-width'),
  panelHeight: document.getElementById('panel-height'),
  panelThickness: document.getElementById('panel-thickness'),
  panelColor: document.getElementById('panel-color'),
  panelPosX: document.getElementById('panel-pos-x'),
  panelPosY: document.getElementById('panel-pos-y'),
  panelPosZ: document.getElementById('panel-pos-z'),
  panelRotX: document.getElementById('panel-rot-x'),
  panelRotY: document.getElementById('panel-rot-y'),
  panelRotZ: document.getElementById('panel-rot-z'),
  panelMount: document.getElementById('panel-mount'),
  dividerInspector: document.getElementById('divider-inspector'),
  dividerSummary: document.getElementById('divider-summary'),
  dividerThickness: document.getElementById('divider-thickness'),
  dividerHeight: document.getElementById('divider-height'),
  controlId: document.getElementById('control-id'),
  controlGroup: document.getElementById('control-group'),
  controlState: document.getElementById('control-state'),
  labelFields: document.getElementById('label-fields'),
  endpointFields: document.getElementById('endpoint-fields'),
  modelName: document.getElementById('model-name'),
  modelPosX: document.getElementById('model-pos-x'),
  modelPosY: document.getElementById('model-pos-y'),
  modelPosZ: document.getElementById('model-pos-z'),
  modelScale: document.getElementById('model-scale'),
  modelRotY: document.getElementById('model-rot-y'),
};

const renderer = new THREE.WebGLRenderer({ canvas: els.canvas, antialias: true, preserveDrawingBuffer: true });
els.canvas.tabIndex = 0;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14181b);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 500);
camera.position.set(5.5, 4.2, 7.2);

const orbit = new OrbitControls(camera, els.canvas);
orbit.target.set(0, 0, 0);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxDistance = 90;
orbit.update();

const hemi = new THREE.HemisphereLight(0xd8e8ff, 0x302415, 1.6);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xffe4b8, 2.2);
keyLight.position.set(5, 8, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x7edcff, 0.8);
fillLight.position.set(-5, 3, -4);
scene.add(fillLight);

const contentRoot = new THREE.Group();
contentRoot.name = 'cockpit_builder_content';
scene.add(contentRoot);

const floorGrid = new THREE.GridHelper(16, 16, 0x4b5557, 0x252b2e);
floorGrid.name = 'editor_floor_grid';
floorGrid.userData.editorOnly = true;
floorGrid.position.y = -1.6;
scene.add(floorGrid);

const loader = new GLTFLoader();
const exporter = new GLTFExporter();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let lastFrameMs = performance.now();

const editor = {
  panels: [],
  models: [],
  activeTypeId: null,
  activeTool: 'select',
  selectedPanelId: null,
  selectedSectionId: null,
  selectedControlId: null,
  selectedDividerId: null,
  selectedModelId: null,
  grab: null,
  dividerDraft: null,
  dirtyInspector: false,
};
window.cockpitBuilderEditor = editor;

setupUi();
loadDivisionPanelTemplate();
createPanel();
animate();

function setupUi() {
  for (const model of KNOWN_MODELS) {
    const option = document.createElement('option');
    option.value = model.url;
    option.textContent = model.label;
    els.modelLibrary.appendChild(option);
  }

  for (const type of CONTROL_CATALOG) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'palette-item';
    button.dataset.typeId = type.id;
    const preview = document.createElement('canvas');
    preview.className = 'palette-preview';
    preview.width = 72;
    preview.height = 52;
    const copy = document.createElement('span');
    copy.className = 'palette-copy';
    copy.innerHTML = `<strong>${type.label}</strong><span>${type.id} ${type.footprint.w}x${type.footprint.h}</span>`;
    button.append(preview, copy);
    button.addEventListener('click', () => setActiveType(type.id));
    els.palette.appendChild(button);
    requestAnimationFrame(() => renderPalettePreview(type, preview));
  }

  els.newPanel.addEventListener('click', () => createPanel());
  els.splitVertical.addEventListener('click', () => splitSelectedSection('vertical'));
  els.splitHorizontal.addEventListener('click', () => splitSelectedSection('horizontal'));
  els.dividerTool.addEventListener('click', () => setActiveTool(editor.activeTool === 'divider' ? 'select' : 'divider'));
  els.resetDivisions.addEventListener('click', resetSelectedPanelDivisions);
  els.deleteSelected.addEventListener('click', deleteSelected);
  els.loadLibraryModel.addEventListener('click', () => {
    const url = els.modelLibrary.value;
    const model = KNOWN_MODELS.find((entry) => entry.url === url);
    loadGlbUrl(url, model?.label || 'Imported GLB');
  });
  els.importGlb.addEventListener('change', handleGlbFile);
  els.exportJson.addEventListener('click', () => downloadJson('cockpit-layout.json', buildExportLayout()));
  els.exportModule.addEventListener('click', () => downloadText('cockpit-runtime.generated.js', generateRuntimeModule(buildExportLayout()), 'text/javascript'));
  els.exportGlb.addEventListener('click', exportSceneGlb);
  els.saveExportFolder.addEventListener('click', saveExportFolder);
  els.savePanelLibrary.addEventListener('click', saveSelectedPanelToLibrary);
  els.deletePanelLibrary.addEventListener('click', deleteSelectedLibraryPanel);
  els.loadPanelLibrary.addEventListener('click', loadSelectedLibraryPanel);
  els.canvas.addEventListener('pointerdown', handlePointerDown);
  els.canvas.addEventListener('pointermove', handlePointerMove);
  els.canvas.addEventListener('pointerup', handlePointerUp);
  els.canvas.addEventListener('pointercancel', handlePointerUp);
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('resize', handleResize);

  bindPanelInspector();
  bindControlInspector();
  bindDividerInspector();
  bindModelInspector();
  refreshLibraryList();
  refreshInspector();
}

function loadDivisionPanelTemplate() {
  loader.load(
    DIVISION_PANEL_MODEL_URL,
    (gltf) => {
      setDivisionPanelTemplate(gltf.scene);
      for (const panel of editor.panels) rebuildPanel(panel);
      setStatus('Division panel GLB loaded');
    },
    undefined,
    () => {
      setStatus('Division panel GLB unavailable; using procedural division fallback');
    }
  );
}

function renderPalettePreview(type, canvas) {
  if (!renderPalettePreview.renderer) {
    renderPalettePreview.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderPalettePreview.renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderPalettePreview.scene = new THREE.Scene();
    renderPalettePreview.camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.1, -1.1, 0.1, 8);
    renderPalettePreview.camera.position.set(0, 0, 4);
    renderPalettePreview.camera.lookAt(0, 0, 0);
    renderPalettePreview.scene.add(new THREE.HemisphereLight(0xffffff, 0x2b2116, 1.8));
    const light = new THREE.DirectionalLight(0xffe1b2, 2.4);
    light.position.set(2, 3, 4);
    renderPalettePreview.scene.add(light);
  }

  const previewRenderer = renderPalettePreview.renderer;
  const previewScene = renderPalettePreview.scene;
  const previewCamera = renderPalettePreview.camera;
  previewRenderer.setSize(canvas.width, canvas.height, false);

  const cleanup = [];
  for (const child of [...previewScene.children]) {
    if (child.userData.previewMesh) {
      previewScene.remove(child);
      cleanup.push(child);
    }
  }
  cleanup.forEach(disposeObject);

  const instance = {
    id: `preview_${type.id}`,
    type: type.id,
    cell: { col: 0, row: 0, w: type.footprint.w, h: type.footprint.h },
    labels: { ...type.defaultLabels },
    state: type.states.includes('lit-green') ? 'lit-green' : type.states[0],
    endpoints: {},
  };
  const mesh = createControlMesh(type, instance, { w: 0.8, h: 0.8 });
  mesh.userData.previewMesh = true;
  const maxSpan = Math.max(type.footprint.w, type.footprint.h);
  mesh.scale.setScalar(maxSpan > 2 ? 0.75 : 1);
  previewScene.add(mesh);
  previewRenderer.render(previewScene, previewCamera);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(previewRenderer.domElement, 0, 0, canvas.width, canvas.height);
}

function setActiveType(typeId) {
  editor.activeTypeId = editor.activeTypeId === typeId ? null : typeId;
  if (editor.activeTypeId) setActiveTool('place-control');
  else if (editor.activeTool === 'place-control') setActiveTool('select');
  for (const button of els.palette.querySelectorAll('.palette-item')) {
    button.classList.toggle('active', button.dataset.typeId === editor.activeTypeId);
  }
  const type = getControlType(editor.activeTypeId);
  setStatus(type ? `Placing ${type.label}` : 'Placement cleared');
}

function setActiveTool(tool) {
  editor.activeTool = tool;
  if (tool !== 'place-control') {
    editor.activeTypeId = null;
    for (const button of els.palette.querySelectorAll('.palette-item')) button.classList.remove('active');
  }
  if (tool !== 'divider' && editor.dividerDraft) cancelDividerDraft();
  els.dividerTool.classList.toggle('active', tool === 'divider');
  updateOrbitAvailability();
  if (tool === 'divider') setStatus('Division tool active: drag on a panel grid to create a raised subpanel.');
}

function updateOrbitAvailability() {
  orbit.enabled = !editor.grab && editor.activeTool !== 'divider';
}

function createPanel(source = null) {
  const id = source?.id ? makeUniqueId(source.id, allPanelIds()) : makeId('panel');
  const index = editor.panels.length;
  const width = source?.width || 4.8;
  const height = source?.height || 2.8;
  const panel = source ? clonePlain(source) : {
    id,
    name: `Panel ${index + 1}`,
    width,
    height,
    thickness: 0.12,
    color: '#555852',
    position: { x: index * 0.24, y: 0, z: -index * 0.12 },
    rotation: { x: -8, y: 0, z: 0 },
    mountedTo: '',
    sections: [
      {
        id: makeId('section'),
        name: 'Main',
        bounds: { x: -width / 2, y: -height / 2, w: width, h: height },
        grid: { cols: 8, rows: 5 },
      },
    ],
    divisions: [],
    controls: [],
  };
  panel.id = id;
  panel.controls = panel.controls || [];
  panel.sections = panel.sections || [];
  panel.divisions = panel.divisions || panel.dividers || [];
  delete panel.dividers;
  panel.position ||= { x: 0, y: 0, z: 0 };
  panel.rotation ||= { x: 0, y: 0, z: 0 };
  panel.mountedTo ||= '';
  ensurePanelControlIds(panel);
  editor.panels.push(panel);
  rebuildPanel(panel);
  selectPanel(panel.id, panel.sections[0]?.id || null);
  setStatus(`${panel.name} created`);
}

function rebuildPanel(panel) {
  if (panel.group) {
    contentRoot.remove(panel.group);
    disposeObject(panel.group);
  }

  const { group, plate } = createPanelPlate(panel.width, panel.height, panel.thickness);
  group.name = `panel_${panel.id}`;
  group.userData.kind = 'panelRoot';
  group.userData.panelId = panel.id;
  group.userData.exportKind = 'cockpitPanel';
  plate.userData.kind = 'panel';
  plate.userData.panelId = panel.id;
  plate.material.color.set(panel.color || '#555852');

  const grid = createGridLines(panel);
  grid.visible = true;
  group.add(grid);
  group.add(createPhysicalDivisions(panel, editor.dividerDraft, editor.selectedDividerId));
  group.add(createPanelFasteners(panel.width, panel.height));

  for (const control of panel.controls) {
    const type = getControlType(control.type);
    const section = panel.sections.find((item) => item.id === control.sectionId) || panel.sections[0];
    if (!type || !section) continue;
    const cellSize = getCellSize(section);
    control.cell.w = Math.max(1, control.cell.w || type.footprint.w);
    control.cell.h = Math.max(1, control.cell.h || type.footprint.h);
    const visual = createControlMesh(type, control, cellSize);
    const center = getControlLocalCenter(section, control);
    visual.position.set(center.x, center.y, 0.03);
    control.visual = visual;
    group.add(visual);
  }

  panel.group = group;
  applyPanelTransform(panel);
  contentRoot.add(group);
}

function applyPanelTransform(panel) {
  if (!panel.group) return;
  panel.group.position.set(panel.position.x, panel.position.y, panel.position.z);
  panel.group.rotation.set(
    THREE.MathUtils.degToRad(panel.rotation.x),
    THREE.MathUtils.degToRad(panel.rotation.y),
    THREE.MathUtils.degToRad(panel.rotation.z)
  );
}

function splitSelectedSection(direction) {
  const panel = getSelectedPanel();
  if (!panel) {
    setStatus('Select a panel section first');
    return;
  }
  const section = panel.sections.find((item) => item.id === editor.selectedSectionId) || panel.sections[0];
  if (!section) return;

  const oldControls = panel.controls
    .filter((control) => control.sectionId === section.id)
    .map((control) => ({ control, center: getControlLocalCenter(section, control) }));

  const nextSections = [];
  const b = section.bounds;
  if (direction === 'vertical') {
    if (b.w < 1.2) return;
    nextSections.push(
      { ...clonePlain(section), id: makeId('section'), name: `${section.name} L`, bounds: { x: b.x, y: b.y, w: b.w / 2, h: b.h } },
      { ...clonePlain(section), id: makeId('section'), name: `${section.name} R`, bounds: { x: b.x + b.w / 2, y: b.y, w: b.w / 2, h: b.h } }
    );
  } else {
    if (b.h < 1.2) return;
    nextSections.push(
      { ...clonePlain(section), id: makeId('section'), name: `${section.name} B`, bounds: { x: b.x, y: b.y, w: b.w, h: b.h / 2 } },
      { ...clonePlain(section), id: makeId('section'), name: `${section.name} T`, bounds: { x: b.x, y: b.y + b.h / 2, w: b.w, h: b.h / 2 } }
    );
  }

  panel.sections = panel.sections.filter((item) => item.id !== section.id).concat(nextSections);
  for (const { control, center } of oldControls) {
    moveControlToLocalPoint(panel, control, center);
  }
  editor.selectedSectionId = nextSections[0].id;
  rebuildPanel(panel);
  refreshInspector();
  setStatus(`${section.name} split ${direction}`);
}

function placeControlAt(panel, section, localPoint) {
  const type = getControlType(editor.activeTypeId);
  if (!type || !section) return;
  const cell = pointToCell(section, localPoint, type.footprint);
  const index = panel.controls.length + 1;
  const id = makeUniqueId(slug(`${type.name}_${index}`), allControlIds());
  const groupName = slug(section.name || panel.name || 'panel');
  const control = {
    id,
    type: type.id,
    sectionId: section.id,
    cell,
    labels: { ...type.defaultLabels },
    group: groupName,
    state: type.states[0] || 'off',
    endpoints: Object.fromEntries(type.endpoints.map((endpoint) => [endpoint, `${groupName}.${id}.${endpoint}`])),
  };
  panel.controls.push(control);
  rebuildPanel(panel);
  selectControl(panel.id, control.id);
  setStatus(`${type.label} placed`);
}

function moveControlToLocalPoint(panel, control, localPoint) {
  const section = panel.sections.find((item) => pointInSection(localPoint, item)) || panel.sections[0];
  const type = getControlType(control.type);
  if (!section || !type) return;
  control.sectionId = section.id;
  control.cell = pointToCell(section, localPoint, type.footprint);
}

function beginDivisionDrag(panel, section, localPoint, pointerId) {
  const startCell = pointToCell(section, clampPointToPanel(panel, localPoint), { w: 1, h: 1 });
  editor.dividerDraft = {
    id: makeUniqueId('division_panel', allDivisionIds(panel)),
    panelId: panel.id,
    sectionId: section.id,
    startCell: { col: startCell.col, row: startCell.row },
    currentCell: { col: startCell.col, row: startCell.row },
    cell: { col: startCell.col, row: startCell.row, w: 1, h: 1 },
    bounds: boundsFromCellRange(section, startCell, startCell),
    border: 0.045,
    height: 0.05,
    style: 'raised-subpanel',
    asset: { ...DIVISION_PANEL_ASSET },
    draft: true,
  };
  editor.selectedPanelId = panel.id;
  editor.selectedSectionId = section.id;
  editor.selectedControlId = null;
  editor.selectedDividerId = null;
  editor.selectedModelId = null;
  try {
    els.canvas.setPointerCapture(pointerId);
  } catch {
    // Pointer capture is best-effort; the canvas still receives normal drags.
  }
  rebuildPanel(panel);
  refreshInspector();
  setStatus('Dragging division panel.');
}

function updateDivisionDrag(event) {
  const draft = editor.dividerDraft;
  if (!draft) return;
  const panel = editor.panels.find((item) => item.id === draft.panelId);
  const section = panel?.sections.find((item) => item.id === draft.sectionId);
  if (!panel || !section) return;
  const localPoint = getPointerPanelLocalPoint(event, panel.id);
  if (!localPoint) return;
  const nextCell = pointToCell(section, clampPointToPanel(panel, localPoint), { w: 1, h: 1 });
  draft.currentCell = { col: nextCell.col, row: nextCell.row };
  draft.cell = cellRangeFromCells(draft.startCell, draft.currentCell);
  draft.bounds = boundsFromCellRange(section, draft.startCell, draft.currentCell);
  rebuildPanel(panel);
  setStatus(`Division ${draft.cell.w} x ${draft.cell.h} grid cells.`);
}

function finalizeDividerDraft() {
  const draft = editor.dividerDraft;
  if (!draft) return;
  const panel = editor.panels.find((item) => item.id === draft.panelId);
  if (!panel) {
    editor.dividerDraft = null;
    return;
  }
  const { draft: _draft, panelId: _panelId, startCell: _startCell, currentCell: _currentCell, ...division } = draft;
  panel.divisions ||= [];
  division.id = makeUniqueId(division.id, allDivisionIds(panel));
  panel.divisions.push(division);
  editor.dividerDraft = null;
  rebuildPanel(panel);
  selectDivider(panel.id, division.id);
  setStatus(`${division.id} created`);
}

function cancelDividerDraft() {
  const panel = editor.dividerDraft
    ? editor.panels.find((item) => item.id === editor.dividerDraft.panelId)
    : null;
  editor.dividerDraft = null;
  if (panel) rebuildPanel(panel);
  setStatus('Division canceled');
}

function resetSelectedPanelDivisions() {
  const panel = getSelectedPanel() || editor.panels[0];
  if (!panel) return;
  panel.sections = [{
    id: makeId('section'),
    name: 'Main',
    bounds: { x: -panel.width / 2, y: -panel.height / 2, w: panel.width, h: panel.height },
    grid: { cols: Math.max(2, Math.round(panel.width * 1.7)), rows: Math.max(2, Math.round(panel.height * 1.7)) },
  }];
  panel.divisions = [];
  for (const control of panel.controls) {
    control.sectionId = panel.sections[0].id;
  }
  editor.dividerDraft = null;
  rebuildPanel(panel);
  selectPanel(panel.id, panel.sections[0].id);
  setStatus(`${panel.name} divisions reset`);
}

function scalePanelLayout(panel, oldWidth, oldHeight) {
  const scaleX = oldWidth > 0 ? panel.width / oldWidth : 1;
  const scaleY = oldHeight > 0 ? panel.height / oldHeight : 1;
  const scaleBounds = (bounds) => ({
    x: bounds.x * scaleX,
    y: bounds.y * scaleY,
    w: bounds.w * scaleX,
    h: bounds.h * scaleY,
  });
  if (!panel.sections.length) {
    panel.sections.push({
      id: makeId('section'),
      name: 'Main',
      bounds: { x: -panel.width / 2, y: -panel.height / 2, w: panel.width, h: panel.height },
      grid: { cols: Math.max(2, Math.round(panel.width * 1.7)), rows: Math.max(2, Math.round(panel.height * 1.7)) },
    });
  } else {
    for (const section of panel.sections) {
      section.bounds = scaleBounds(section.bounds);
    }
  }
  for (const division of panel.divisions || []) {
    if (division.bounds) {
      division.bounds = {
        x: division.bounds.x * scaleX,
        y: division.bounds.y * scaleY,
        w: division.bounds.w * scaleX,
        h: division.bounds.h * scaleY,
      };
    }
  }
}

function deleteSelected() {
  if (editor.selectedControlId) {
    const panel = getSelectedPanel();
    if (!panel) return;
    const id = editor.selectedControlId;
    panel.controls = panel.controls.filter((control) => control.id !== id);
    editor.selectedControlId = null;
    rebuildPanel(panel);
    selectPanel(panel.id, panel.sections[0]?.id || null);
    setStatus(`${id} deleted`);
    return;
  }

  if (editor.selectedDividerId) {
    const panel = getSelectedPanel();
    if (!panel) return;
    const id = editor.selectedDividerId;
    panel.divisions = (panel.divisions || []).filter((division) => division.id !== id);
    editor.selectedDividerId = null;
    rebuildPanel(panel);
    selectPanel(panel.id, panel.sections[0]?.id || null);
    setStatus(`${id} deleted`);
    return;
  }

  if (editor.selectedModelId) {
    const model = getSelectedModel();
    if (!model || !window.confirm(`Delete ${model.name}?`)) return;
    contentRoot.remove(model.group);
    disposeObject(model.group);
    editor.models = editor.models.filter((item) => item.id !== model.id);
    clearSelection();
    setStatus(`${model.name} deleted`);
    return;
  }

  const panel = getSelectedPanel();
  if (panel && window.confirm(`Delete ${panel.name}?`)) {
    contentRoot.remove(panel.group);
    disposeObject(panel.group);
    editor.panels = editor.panels.filter((item) => item.id !== panel.id);
    clearSelection();
    setStatus(`${panel.name} deleted`);
  }
}

function clampPointToPanel(panel, point) {
  return {
    x: THREE.MathUtils.clamp(point.x, -panel.width / 2, panel.width / 2),
    y: THREE.MathUtils.clamp(point.y, -panel.height / 2, panel.height / 2),
  };
}

function cellRangeFromCells(a, b) {
  const col = Math.min(a.col, b.col);
  const row = Math.min(a.row, b.row);
  return {
    col,
    row,
    w: Math.abs(a.col - b.col) + 1,
    h: Math.abs(a.row - b.row) + 1,
  };
}

function boundsFromCellRange(section, a, b) {
  const range = cellRangeFromCells(a, b);
  const cellSize = getCellSize(section);
  return {
    x: section.bounds.x + range.col * cellSize.w,
    y: section.bounds.y + range.row * cellSize.h,
    w: range.w * cellSize.w,
    h: range.h * cellSize.h,
  };
}

function handlePointerDown(event) {
  els.canvas.focus({ preventScroll: true });
  if (editor.grab) {
    confirmGrab();
    return;
  }

  const hit = getPointerHit(event);
  if (!hit) {
    clearSelection();
    return;
  }

  if (hit.controlId) {
    const panel = editor.panels.find((item) => item.controls.some((control) => control.id === hit.controlId));
    const control = panel?.controls.find((item) => item.id === hit.controlId);
    const type = control ? getControlType(control.type) : null;
    if (panel && control && type) {
      selectControl(panel.id, control.id);
      pulseControl(control.visual, type, control);
      refreshInspector();
      setStatus(`${control.id} ${control.state}`);
    }
    return;
  }

  if (hit.dividerId) {
    if (editor.activeTool === 'divider') {
      const panel = editor.panels.find((item) => item.id === hit.panelId);
      if (!panel) return;
      const localPoint = panel.group.worldToLocal(hit.point.clone());
      const section = panel.sections.find((item) => pointInSection(localPoint, item)) || panel.sections[0];
      beginDivisionDrag(panel, section, localPoint, event.pointerId);
      return;
    }
    selectDivider(hit.panelId, hit.dividerId);
    setStatus(`${hit.dividerId} selected`);
    return;
  }

  if (hit.panelId) {
    const panel = editor.panels.find((item) => item.id === hit.panelId);
    if (!panel) return;
    const localPoint = panel.group.worldToLocal(hit.point.clone());
    const section = panel.sections.find((item) => pointInSection(localPoint, item)) || panel.sections[0];
    if (editor.activeTool === 'divider') {
      beginDivisionDrag(panel, section, localPoint, event.pointerId);
      return;
    }
    selectPanel(panel.id, section?.id || null);
    if (editor.activeTool === 'place-control' && editor.activeTypeId && section) placeControlAt(panel, section, localPoint);
    return;
  }

  if (hit.modelId) {
    selectModel(hit.modelId);
  }
}

function handlePointerMove(event) {
  if (editor.dividerDraft) {
    event.preventDefault();
    updateDivisionDrag(event);
    return;
  }
  if (!editor.grab) return;
  event.preventDefault();
  const target = getGrabTarget();
  if (!target) return;
  const speed = event.shiftKey ? 0.006 : 0.025;
  const dx = event.movementX * speed;
  const dy = -event.movementY * speed;

  if (!editor.grab.axis) {
    target.x += dx;
    target.z -= dy;
  } else if (editor.grab.axis === 'x') {
    target.x += dx;
  } else if (editor.grab.axis === 'y') {
    target.y += dy;
  } else if (editor.grab.axis === 'z') {
    target.z -= dy;
  }
  applyTransformToSelectedObject();
  refreshInspector();
}

function handlePointerUp(event) {
  if (!editor.dividerDraft) return;
  event.preventDefault();
  try {
    els.canvas.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer capture may not be active if the browser did not grant it.
  }
  finalizeDividerDraft();
}

function handleKeyDown(event) {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;

  if (event.code === 'Escape') {
    if (editor.dividerDraft) cancelDividerDraft();
    else if (editor.grab) cancelGrab();
    else if (editor.activeTool === 'divider') setActiveTool('select');
    else if (editor.activeTypeId) setActiveType(null);
    return;
  }

  if (event.code === 'Delete' || event.code === 'Backspace') {
    event.preventDefault();
    deleteSelected();
    return;
  }

  if (event.code === 'KeyG') {
    event.preventDefault();
    beginGrab();
    return;
  }

  if (editor.grab && ['KeyX', 'KeyY', 'KeyZ'].includes(event.code)) {
    editor.grab.axis = event.code.replace('Key', '').toLowerCase();
    setStatus(`Grab axis ${editor.grab.axis.toUpperCase()}`);
    return;
  }

  if (editor.grab && event.code === 'Enter') {
    confirmGrab();
    return;
  }

  const target = getTransformTargetModel();
  if (target && (event.code === 'KeyQ' || event.code === 'KeyE')) {
    event.preventDefault();
    target.rotation.y += event.code === 'KeyQ' ? 5 : -5;
    applyTransformToSelectedObject();
    refreshInspector();
  }
}

function beginGrab() {
  let target = getGrabTarget();
  if (!target && editor.panels.length) {
    const panel = editor.panels[0];
    selectPanel(panel.id, panel.sections[0]?.id || null);
    target = getGrabTarget();
  }
  if (!target) {
    setStatus('Select a panel or GLB model before grab');
    return;
  }
  editor.grab = {
    axis: null,
    selectedPanelId: editor.selectedPanelId,
    selectedModelId: editor.selectedModelId,
    original: clonePlain(target),
  };
  updateOrbitAvailability();
  setStatus('Grab active');
}

function confirmGrab() {
  if (!editor.grab) return;
  editor.grab = null;
  updateOrbitAvailability();
  applyTransformToSelectedObject();
  refreshInspector();
  setStatus('Placement confirmed');
}

function cancelGrab() {
  const target = getGrabTarget();
  if (target && editor.grab?.original) {
    target.x = editor.grab.original.x;
    target.y = editor.grab.original.y;
    target.z = editor.grab.original.z;
    applyTransformToSelectedObject();
  }
  editor.grab = null;
  updateOrbitAvailability();
  refreshInspector();
  setStatus('Placement canceled');
}

function getGrabTarget() {
  const panel = getSelectedPanel();
  if (panel) return panel.position;
  const model = getSelectedModel();
  if (model) return model.position;
  return null;
}

function getTransformTargetModel() {
  return getSelectedPanel() || getSelectedModel();
}

function applyTransformToSelectedObject() {
  const panel = getSelectedPanel();
  if (panel) applyPanelTransform(panel);
  const model = getSelectedModel();
  if (model) applyModelTransform(model);
}

function getPointerHit(event) {
  const rect = els.canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(contentRoot.children, true);
  for (const hit of hits) {
    if (hit.object.userData.controlId) return { controlId: hit.object.userData.controlId, point: hit.point };
  }
  for (const hit of hits) {
    if (hit.object.userData.kind === 'division' && hit.object.userData.divisionId) {
      return {
        panelId: hit.object.userData.panelId,
        dividerId: hit.object.userData.divisionId,
        point: hit.point,
      };
    }
  }
  for (const hit of hits) {
    if (hit.object.userData.kind === 'panel' || hit.object.userData.panelId) {
      return { panelId: hit.object.userData.panelId, point: hit.point };
    }
  }
  for (const hit of hits) {
    if (hit.object.userData.modelId) return { modelId: hit.object.userData.modelId, point: hit.point };
  }
  return null;
}

function getPointerPanelLocalPoint(event, panelId) {
  const panel = editor.panels.find((item) => item.id === panelId);
  if (!panel) return null;
  const rect = els.canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(contentRoot.children, true);
  for (const hit of hits) {
    const hitPanelId = hit.object.userData.panelId;
    if (hitPanelId === panelId) return panel.group.worldToLocal(hit.point.clone());
  }
  return null;
}

function selectPanel(panelId, sectionId = null) {
  const previousDividerPanel = editor.selectedDividerId ? getSelectedPanel() : null;
  editor.selectedPanelId = panelId;
  editor.selectedSectionId = sectionId;
  editor.selectedControlId = null;
  editor.selectedDividerId = null;
  editor.selectedModelId = null;
  if (previousDividerPanel) rebuildPanel(previousDividerPanel);
  refreshSelectionHighlights();
  refreshInspector();
}

function selectControl(panelId, controlId) {
  const previousDividerPanel = editor.selectedDividerId ? getSelectedPanel() : null;
  const panel = editor.panels.find((item) => item.id === panelId);
  const control = panel?.controls.find((item) => item.id === controlId);
  editor.selectedPanelId = panelId;
  editor.selectedSectionId = control?.sectionId || null;
  editor.selectedControlId = controlId;
  editor.selectedDividerId = null;
  editor.selectedModelId = null;
  if (previousDividerPanel) rebuildPanel(previousDividerPanel);
  refreshSelectionHighlights();
  refreshInspector();
}

function selectDivider(panelId, dividerId) {
  editor.selectedPanelId = panelId;
  editor.selectedSectionId = null;
  editor.selectedControlId = null;
  editor.selectedDividerId = dividerId;
  editor.selectedModelId = null;
  const panel = getSelectedPanel();
  if (panel) rebuildPanel(panel);
  refreshSelectionHighlights();
  refreshInspector();
}

function selectModel(modelId) {
  const previousDividerPanel = editor.selectedDividerId ? getSelectedPanel() : null;
  editor.selectedModelId = modelId;
  editor.selectedPanelId = null;
  editor.selectedSectionId = null;
  editor.selectedControlId = null;
  editor.selectedDividerId = null;
  if (previousDividerPanel) rebuildPanel(previousDividerPanel);
  refreshSelectionHighlights();
  refreshInspector();
}

function clearSelection() {
  const previousDividerPanel = editor.selectedDividerId ? getSelectedPanel() : null;
  editor.selectedPanelId = null;
  editor.selectedSectionId = null;
  editor.selectedControlId = null;
  editor.selectedDividerId = null;
  editor.selectedModelId = null;
  if (previousDividerPanel) rebuildPanel(previousDividerPanel);
  refreshSelectionHighlights();
  refreshInspector();
}

function refreshSelectionHighlights() {
  for (const panel of editor.panels) {
    if (!panel.group) continue;
    panel.group.traverse((object) => {
      if (object.name === 'panel_plate') {
        object.material.emissive = object.material.emissive || new THREE.Color(0x000000);
        object.material.emissive.setHex(panel.id === editor.selectedPanelId ? 0x182f36 : 0x000000);
        object.material.emissiveIntensity = panel.id === editor.selectedPanelId ? 0.55 : 0;
      }
    });
    for (const control of panel.controls) {
      if (!control.visual) continue;
      const selected = control.id === editor.selectedControlId;
      control.visual.scale.setScalar(selected ? 1.08 : 1);
    }
  }
  for (const model of editor.models) {
    if (model.group) model.group.userData.selected = model.id === editor.selectedModelId;
  }
}

function refreshInspector() {
  const panel = getSelectedPanel();
  const control = getSelectedControl();
  const divider = getSelectedDivider();
  const model = getSelectedModel();
  els.panelInspector.hidden = !panel || !!control || !!divider;
  els.controlInspector.hidden = !control;
  els.dividerInspector.hidden = !divider;
  els.modelInspector.hidden = !model;

  if (control) {
    const type = getControlType(control.type);
    els.selectionSummary.textContent = `${control.id} (${type?.label || control.type})`;
    refreshControlInspector(control, type);
    return;
  }

  if (divider) {
    els.selectionSummary.textContent = `${divider.id} (${divider.cell?.w || 1} x ${divider.cell?.h || 1} cells)`;
    refreshDividerInspector(divider);
    return;
  }

  if (panel) {
    els.selectionSummary.textContent = `${panel.name} (${panel.controls.length} controls)`;
    refreshPanelInspector(panel);
    return;
  }

  if (model) {
    els.selectionSummary.textContent = `${model.name} (${model.source.type})`;
    refreshModelInspector(model);
    return;
  }

  els.selectionSummary.textContent = 'No selection';
}

function refreshPanelInspector(panel) {
  setInputValue(els.panelName, panel.name);
  setInputValue(els.panelWidth, panel.width);
  setInputValue(els.panelHeight, panel.height);
  setInputValue(els.panelThickness, panel.thickness || 0.12);
  if (els.panelColor.value !== panel.color) els.panelColor.value = panel.color || '#555852';
  setInputValue(els.panelPosX, panel.position.x);
  setInputValue(els.panelPosY, panel.position.y);
  setInputValue(els.panelPosZ, panel.position.z);
  setInputValue(els.panelRotX, panel.rotation.x);
  setInputValue(els.panelRotY, panel.rotation.y);
  setInputValue(els.panelRotZ, panel.rotation.z);
  els.panelMount.innerHTML = '<option value="">Scene root</option>';
  for (const model of editor.models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.name;
    option.selected = panel.mountedTo === model.id;
    els.panelMount.appendChild(option);
  }
}

function refreshControlInspector(control, type) {
  setInputValue(els.controlId, control.id);
  setInputValue(els.controlGroup, control.group || '');
  els.controlState.innerHTML = '';
  for (const state of type.states) {
    const option = document.createElement('option');
    option.value = state;
    option.textContent = state;
    option.selected = state === control.state;
    els.controlState.appendChild(option);
  }

  els.labelFields.innerHTML = '<h3>Labels</h3>';
  for (const slot of type.labelSlots) {
    const label = document.createElement('label');
    label.textContent = slot;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = control.labels?.[slot] || '';
    input.dataset.slot = slot;
    input.addEventListener('input', () => {
      control.labels[slot] = input.value;
      rebuildPanel(getSelectedPanel());
      selectControl(editor.selectedPanelId, control.id);
    });
    label.appendChild(input);
    els.labelFields.appendChild(label);
  }

  els.endpointFields.innerHTML = '<h3>Endpoints</h3>';
  for (const endpoint of type.endpoints) {
    const label = document.createElement('label');
    label.textContent = endpoint;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = control.endpoints?.[endpoint] || '';
    input.dataset.endpoint = endpoint;
    input.addEventListener('input', () => {
      control.endpoints[endpoint] = input.value;
    });
    label.appendChild(input);
    els.endpointFields.appendChild(label);
  }
}

function refreshDividerInspector(divider) {
  els.dividerSummary.textContent = `${divider.id}: raised subpanel`;
  setInputValue(els.dividerThickness, divider.border || 0.045);
  setInputValue(els.dividerHeight, divider.height || 0.045);
}

function refreshModelInspector(model) {
  setInputValue(els.modelName, model.name);
  setInputValue(els.modelPosX, model.position.x);
  setInputValue(els.modelPosY, model.position.y);
  setInputValue(els.modelPosZ, model.position.z);
  setInputValue(els.modelScale, model.scale);
  setInputValue(els.modelRotY, model.rotation.y);
}

function bindPanelInspector() {
  els.panelName.addEventListener('input', () => {
    const panel = getSelectedPanel();
    if (!panel) return;
    panel.name = els.panelName.value;
    refreshInspector();
  });
  els.panelMount.addEventListener('change', () => {
    const panel = getSelectedPanel();
    if (!panel) return;
    panel.mountedTo = els.panelMount.value;
  });
  for (const [input, key] of [
    [els.panelWidth, 'width'],
    [els.panelHeight, 'height'],
    [els.panelThickness, 'thickness'],
  ]) {
    input.addEventListener('change', () => {
      const panel = getSelectedPanel();
      if (!panel) return;
      const oldWidth = panel.width;
      const oldHeight = panel.height;
      const min = key === 'thickness' ? 0.02 : 1;
      panel[key] = Math.max(min, Number(input.value) || panel[key]);
      if (key === 'width' || key === 'height') scalePanelLayout(panel, oldWidth, oldHeight);
      rebuildPanel(panel);
      refreshInspector();
    });
  }
  els.panelColor.addEventListener('input', () => {
    const panel = getSelectedPanel();
    if (!panel) return;
    panel.color = els.panelColor.value;
    rebuildPanel(panel);
  });
  bindTransformInputs('panel');
}

function bindControlInspector() {
  els.controlId.addEventListener('change', () => {
    const control = getSelectedControl();
    const panel = getSelectedPanel();
    if (!control || !panel) return;
    const nextId = makeUniqueId(slug(els.controlId.value || control.id), allControlIds().filter((id) => id !== control.id));
    control.id = nextId;
    rebuildPanel(panel);
    selectControl(panel.id, nextId);
  });
  els.controlGroup.addEventListener('input', () => {
    const control = getSelectedControl();
    if (control) control.group = slug(els.controlGroup.value || 'panel_group');
  });
  els.controlState.addEventListener('change', () => {
    const control = getSelectedControl();
    const type = control ? getControlType(control.type) : null;
    if (!control || !type) return;
    control.state = els.controlState.value;
    if (control.visual) applyControlState(control.visual, type, control);
  });
}

function bindDividerInspector() {
  for (const [input, key] of [
    [els.dividerThickness, 'border'],
    [els.dividerHeight, 'height'],
  ]) {
    input.addEventListener('input', () => {
      const divider = getSelectedDivider();
      const panel = getSelectedPanel();
      if (!divider || !panel) return;
      divider[key] = Math.max(0.01, Number(input.value) || divider[key] || 0.045);
      rebuildPanel(panel);
      refreshInspector();
    });
  }
}

function bindModelInspector() {
  els.modelName.addEventListener('input', () => {
    const model = getSelectedModel();
    if (!model) return;
    model.name = els.modelName.value;
    if (model.group) model.group.name = `model_${slug(model.name)}`;
    refreshInspector();
  });
  bindTransformInputs('model');
}

function bindTransformInputs(kind) {
  const prefix = kind === 'panel' ? 'panel' : 'model';
  const map = kind === 'panel'
    ? [
      [els.panelPosX, 'position', 'x'],
      [els.panelPosY, 'position', 'y'],
      [els.panelPosZ, 'position', 'z'],
      [els.panelRotX, 'rotation', 'x'],
      [els.panelRotY, 'rotation', 'y'],
      [els.panelRotZ, 'rotation', 'z'],
    ]
    : [
      [els.modelPosX, 'position', 'x'],
      [els.modelPosY, 'position', 'y'],
      [els.modelPosZ, 'position', 'z'],
      [els.modelRotY, 'rotation', 'y'],
    ];
  for (const [input, field, axis] of map) {
    input.addEventListener('input', () => {
      const target = prefix === 'panel' ? getSelectedPanel() : getSelectedModel();
      if (!target) return;
      target[field][axis] = Number(input.value) || 0;
      prefix === 'panel' ? applyPanelTransform(target) : applyModelTransform(target);
    });
  }
  if (kind === 'model') {
    els.modelScale.addEventListener('input', () => {
      const model = getSelectedModel();
      if (!model) return;
      model.scale = Math.max(0.01, Number(els.modelScale.value) || 1);
      applyModelTransform(model);
    });
  }
}

function handleGlbFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  loadGlbUrl(url, file.name.replace(/\.(glb|gltf)$/i, ''), { type: 'local-file', fileName: file.name, objectUrl: url });
  event.target.value = '';
}

function loadGlbUrl(url, name, source = null) {
  setStatus(`Loading ${name}`);
  loader.load(
    url,
    (gltf) => {
      addImportedModel(gltf.scene, name, source || { type: 'public-url', url });
      setStatus(`${name} loaded`);
    },
    undefined,
    (error) => {
      console.error(error);
      setStatus(`Failed to load ${name}`);
    }
  );
}

function addImportedModel(sceneObject, name, source) {
  const id = makeUniqueId(slug(name || 'glb_model'), allModelIds());
  const wrapper = new THREE.Group();
  wrapper.name = `model_${id}`;
  wrapper.userData.kind = 'modelRoot';
  wrapper.userData.modelId = id;
  wrapper.userData.exportKind = 'glbModel';
  wrapper.add(sceneObject);
  wrapper.traverse((object) => {
    object.userData.modelId = id;
    object.castShadow = object.isMesh ? true : object.castShadow;
    object.receiveShadow = object.isMesh ? true : object.receiveShadow;
  });
  const model = {
    id,
    name,
    source,
    position: { x: 0, y: -1.2, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: 1,
    group: wrapper,
  };
  editor.models.push(model);
  applyModelTransform(model);
  contentRoot.add(wrapper);
  selectModel(id);
}

function applyModelTransform(model) {
  if (!model.group) return;
  model.group.position.set(model.position.x, model.position.y, model.position.z);
  model.group.rotation.set(
    THREE.MathUtils.degToRad(model.rotation.x || 0),
    THREE.MathUtils.degToRad(model.rotation.y || 0),
    THREE.MathUtils.degToRad(model.rotation.z || 0)
  );
  model.group.scale.setScalar(model.scale || 1);
}

function saveSelectedPanelToLibrary() {
  const panel = getSelectedPanel();
  if (!panel) {
    setStatus('Select a panel before saving');
    return;
  }
  const library = readPanelLibrary();
  const saved = stripPanelForExport(panel);
  saved.savedAt = new Date().toISOString();
  const existingIndex = library.findIndex((item) => item.name === saved.name);
  if (existingIndex >= 0) library[existingIndex] = saved;
  else library.push(saved);
  writePanelLibrary(library);
  refreshLibraryList();
  setStatus(`${saved.name} saved`);
}

function loadSelectedLibraryPanel() {
  const library = readPanelLibrary();
  const panel = library[els.panelLibrary.selectedIndex];
  if (!panel) {
    setStatus('Choose a saved panel');
    return;
  }
  const loaded = clonePlain(panel);
  loaded.id = makeUniqueId(slug(loaded.name || 'panel'), allPanelIds());
  loaded.name = `${loaded.name} Copy`;
  loaded.position = { x: 0, y: 0.4, z: 0 };
  loaded.rotation = { x: -8, y: 0, z: 0 };
  createPanel(loaded);
}

function deleteSelectedLibraryPanel() {
  const index = els.panelLibrary.selectedIndex;
  if (index < 0) return;
  const library = readPanelLibrary();
  const [removed] = library.splice(index, 1);
  writePanelLibrary(library);
  refreshLibraryList();
  setStatus(`${removed?.name || 'Panel'} deleted`);
}

function refreshLibraryList() {
  const library = readPanelLibrary();
  els.panelLibrary.innerHTML = '';
  for (const panel of library) {
    const option = document.createElement('option');
    option.textContent = `${panel.name} (${panel.controls?.length || 0})`;
    els.panelLibrary.appendChild(option);
  }
}

function readPanelLibrary() {
  try {
    return JSON.parse(localStorage.getItem(LIBRARY_KEY) || '[]');
  } catch {
    return [];
  }
}

function writePanelLibrary(library) {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(library));
}

function buildExportLayout() {
  return {
    version: '0.1.0',
    exportedAt: new Date().toISOString(),
    coordinateSystem: {
      panelFace: '+Z',
      units: 'meters',
      rotations: 'degrees',
    },
    assets: {
      divisionPanel: clonePlain(DIVISION_PANEL_ASSET),
    },
    catalog: CONTROL_CATALOG.map(({ id, name, category, footprint, states, labelSlots, endpoints }) => ({
      id, name, category, footprint, states, labelSlots, endpoints,
    })),
    models: editor.models.map(stripModelForExport),
    panels: editor.panels.map(stripPanelForExport),
  };
}

function stripPanelForExport(panel) {
  return {
    id: panel.id,
    name: panel.name,
    width: panel.width,
    height: panel.height,
    thickness: panel.thickness,
    color: panel.color,
    position: clonePlain(panel.position),
    rotation: clonePlain(panel.rotation),
    mountedTo: panel.mountedTo || '',
    sections: clonePlain(panel.sections),
    divisions: (panel.divisions || []).map(stripDivisionForExport),
    controls: panel.controls.map(({ visual, ...control }) => clonePlain(control)),
  };
}

function stripDivisionForExport(division) {
  return {
    ...clonePlain(division),
    asset: clonePlain(division.asset || DIVISION_PANEL_ASSET),
  };
}

function stripModelForExport(model) {
  return {
    id: model.id,
    name: model.name,
    source: model.source.type === 'local-file'
      ? { type: 'local-file', fileName: model.source.fileName }
      : { type: 'public-url', url: model.source.url },
    position: clonePlain(model.position),
    rotation: clonePlain(model.rotation),
    scale: model.scale,
  };
}

function exportSceneGlb() {
  setStatus('Exporting GLB');
  exportSceneArrayBuffer()
    .then((result) => {
      const blob = result instanceof ArrayBuffer
        ? new Blob([result], { type: 'model/gltf-binary' })
        : new Blob([JSON.stringify(result, null, 2)], { type: 'model/gltf+json' });
      downloadBlob('cockpit-package.glb', blob);
      setStatus('GLB exported');
    })
    .catch((error) => {
      console.error(error);
      setStatus('GLB export failed');
    });
}

function exportSceneArrayBuffer() {
  const exportRoot = sanitizeCloneForExport(contentRoot);
  exportRoot.userData.cockpitLayout = buildExportLayout();
  return new Promise((resolve, reject) => {
    exporter.parse(
      exportRoot,
      (result) => {
        resolve(result);
      },
      (error) => {
        reject(error);
      },
      { binary: true, onlyVisible: true, includeCustomExtensions: false }
    );
  });
}

async function saveExportFolder() {
  const layout = buildExportLayout();
  const projectName = `${slug(layout.panels[0]?.name || 'cockpit_project')}_${formatExportTimestamp(new Date())}`;
  setStatus('Building export folder package');
  try {
    const glb = await exportSceneArrayBuffer();
    const files = [
      {
        path: 'layout/cockpit-layout.json',
        content: JSON.stringify(layout, null, 2),
      },
      {
        path: 'runtime/cockpit-runtime.generated.js',
        content: generateRuntimeModule(layout),
      },
      {
        path: 'manifest.json',
        content: JSON.stringify({
          name: projectName,
          version: layout.version,
          exportedAt: layout.exportedAt,
          panels: layout.panels.map((panel) => panel.id),
          models: layout.models.map((model) => model.id),
          files: [
            'layout/cockpit-layout.json',
            'runtime/cockpit-runtime.generated.js',
            'models/cockpit-package.glb',
          ],
        }, null, 2),
      },
      {
        path: 'README.md',
        content: [
          `# ${projectName}`,
          '',
          'Generated by MachineHum Cockpit Builder.',
          '',
          '- `layout/cockpit-layout.json`: canonical editable layout data.',
          '- `runtime/cockpit-runtime.generated.js`: endpoint/runtime binding starter.',
          '- `models/cockpit-package.glb`: visual cockpit package with userData identifiers.',
          '',
        ].join('\n'),
      },
    ];
    if (glb instanceof ArrayBuffer) {
      files.push({
        path: 'models/cockpit-package.glb',
        encoding: 'base64',
        content: arrayBufferToBase64(glb),
      });
    } else {
      files.push({
        path: 'models/cockpit-package.gltf',
        content: JSON.stringify(glb, null, 2),
      });
    }

    const response = await fetch('/api/cockpit-builder/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectName, files }),
    });
    if (!response.ok) throw new Error(await response.text());
    const result = await response.json();
    setStatus(`Saved export folder: ${result.path}`);
  } catch (error) {
    console.warn('Local folder save failed; downloading JSON fallback.', error);
    downloadJson(`${projectName}-layout.json`, layout);
    setStatus('Folder save unavailable; downloaded JSON fallback.');
  }
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function formatExportTimestamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function sanitizeCloneForExport(root) {
  const clone = root.clone(true);
  const remove = [];
  clone.traverse((object) => {
    object.userData = cleanUserData(object.userData);
    if (object.userData.editorOnly || object.name.startsWith('editor_')) remove.push(object);
  });
  for (const object of remove) {
    object.parent?.remove(object);
  }
  return clone;
}

function cleanUserData(userData) {
  const allowed = {};
  for (const [key, value] of Object.entries(userData || {})) {
    if (key === 'parts' || key === 'editorOnly' || key === 'selected') continue;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) allowed[key] = value;
  }
  return allowed;
}

function generateRuntimeModule(layout) {
  return `import * as THREE from 'three';

export const cockpitLayout = ${JSON.stringify(layout, null, 2)};

export function createCockpitRuntime({ scene, camera, domElement, endpointHandlers = {} }) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const controls = new Map();

  for (const panel of cockpitLayout.panels) {
    for (const control of panel.controls) {
      controls.set(control.id, { ...control, panelId: panel.id });
    }
  }

  function findControlId(object) {
    let current = object;
    while (current) {
      if (current.userData?.controlId) return current.userData.controlId;
      const match = /^control_(.+)$/.exec(current.name || '');
      if (match) return match[1];
      current = current.parent;
    }
    return null;
  }

  function dispatch(control, eventName, payload = {}) {
    const endpoint = control.endpoints?.[eventName];
    if (endpoint && endpointHandlers[endpoint]) {
      endpointHandlers[endpoint]({ control, eventName, ...payload });
    }
    const stateEndpoint = control.endpoints?.onStateChanged;
    if (eventName !== 'onStateChanged' && stateEndpoint && endpointHandlers[stateEndpoint]) {
      endpointHandlers[stateEndpoint]({ control, eventName: 'onStateChanged', ...payload });
    }
  }

  function cycleControlState(control) {
    const states = cockpitLayout.catalog.find((type) => type.id === control.type)?.states || [];
    if (!states.length) return;
    const index = Math.max(0, states.indexOf(control.state));
    control.state = states[(index + 1) % states.length];
  }

  function animateObject(controlId, state) {
    const root = scene.getObjectByName(\`control_\${controlId}\`);
    if (!root) return;
    const pressed = state === 'pressed' || state === 'latched' || state.startsWith('lit-');
    root.traverse((object) => {
      if (object.name === 'cap') object.position.z = pressed ? 0.045 : 0.075;
      if (object.name === 'lever') object.rotation.x = state === 'up' ? Math.PI / 2 - 0.46 : state === 'down' ? Math.PI / 2 + 0.46 : Math.PI / 2;
      if (object.name === 'knob_pivot') object.rotation.z += 0.22;
    });
  }

  function handlePointerDown(event) {
    const rect = domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(scene.children, true);
    for (const hit of hits) {
      const controlId = findControlId(hit.object);
      if (!controlId || !controls.has(controlId)) continue;
      const control = controls.get(controlId);
      dispatch(control, 'onPress', { hit });
      cycleControlState(control);
      animateObject(controlId, control.state);
      dispatch(control, 'onToggle', { hit });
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
    setState(controlId, state) {
      const control = controls.get(controlId);
      if (!control) return;
      control.state = state;
      animateObject(controlId, state);
      dispatch(control, 'onStateChanged', { state });
    },
    dispatch(controlId, eventName, payload) {
      const control = controls.get(controlId);
      if (control) dispatch(control, eventName, payload);
    },
  };
}
`;
}

function getCellSize(section) {
  return {
    w: section.bounds.w / Math.max(1, section.grid.cols),
    h: section.bounds.h / Math.max(1, section.grid.rows),
  };
}

function getControlLocalCenter(section, control) {
  const cellSize = getCellSize(section);
  return {
    x: section.bounds.x + (control.cell.col + control.cell.w / 2) * cellSize.w,
    y: section.bounds.y + (control.cell.row + control.cell.h / 2) * cellSize.h,
  };
}

function pointToCell(section, point, footprint) {
  const cellSize = getCellSize(section);
  const maxCol = Math.max(0, section.grid.cols - footprint.w);
  const maxRow = Math.max(0, section.grid.rows - footprint.h);
  return {
    col: THREE.MathUtils.clamp(Math.floor((point.x - section.bounds.x) / cellSize.w), 0, maxCol),
    row: THREE.MathUtils.clamp(Math.floor((point.y - section.bounds.y) / cellSize.h), 0, maxRow),
    w: footprint.w,
    h: footprint.h,
  };
}

function pointInSection(point, section) {
  const b = section.bounds;
  return point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h;
}

function getSelectedPanel() {
  return editor.panels.find((panel) => panel.id === editor.selectedPanelId) || null;
}

function getSelectedControl() {
  const panel = getSelectedPanel();
  return panel?.controls.find((control) => control.id === editor.selectedControlId) || null;
}

function getSelectedDivider() {
  const panel = getSelectedPanel();
  return panel?.divisions?.find((division) => division.id === editor.selectedDividerId) || null;
}

function getSelectedModel() {
  return editor.models.find((model) => model.id === editor.selectedModelId) || null;
}

function ensurePanelControlIds(panel) {
  const used = new Set();
  for (const control of panel.controls) {
    control.id = makeUniqueId(slug(control.id || control.type || 'control'), used);
    used.add(control.id);
    control.labels ||= {};
    control.endpoints ||= {};
    control.group ||= slug(panel.name || 'panel');
    control.cell ||= { col: 0, row: 0, w: 1, h: 1 };
  }
}

function setInputValue(input, value) {
  const next = typeof value === 'number' ? Number(value.toFixed(3)) : value;
  if (String(input.value) !== String(next)) input.value = next ?? '';
}

function allPanelIds() {
  return editor.panels.map((panel) => panel.id);
}

function allControlIds() {
  return editor.panels.flatMap((panel) => panel.controls.map((control) => control.id));
}

function allDivisionIds(panel = null) {
  const panels = panel ? [panel] : editor.panels;
  return panels.flatMap((item) => (item.divisions || []).map((division) => division.id));
}

function allModelIds() {
  return editor.models.map((model) => model.id);
}

function makeId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeUniqueId(base, existing) {
  const used = existing instanceof Set ? existing : new Set(existing);
  let candidate = slug(base || 'item');
  let index = 2;
  while (used.has(candidate)) {
    candidate = `${slug(base || 'item')}_${index}`;
    index++;
  }
  return candidate;
}

function slug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'item';
}

function clonePlain(value) {
  return JSON.parse(JSON.stringify(value));
}

function setStatus(message) {
  els.status.textContent = message;
}

function downloadJson(filename, value) {
  downloadText(filename, JSON.stringify(value, null, 2), 'application/json');
}

function downloadText(filename, text, type) {
  downloadBlob(filename, new Blob([text], { type }));
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) {
      child.material.forEach((mat) => disposeMaterial(mat));
    } else {
      disposeMaterial(child.material);
    }
  });
}

function disposeMaterial(material) {
  if (!material) return;
  for (const value of Object.values(material)) {
    if (value?.isTexture) value.dispose();
  }
  material.dispose?.();
}

function handleResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  const now = performance.now();
  const delta = Math.min(0.05, (now - lastFrameMs) / 1000);
  lastFrameMs = now;
  updateControlAnimations(contentRoot, delta);
  orbit.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
