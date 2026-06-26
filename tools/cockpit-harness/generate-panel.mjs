#!/usr/bin/env node
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONTROL_CATALOG } from '../../src/cockpitBuilder/catalog.js';

const HARNESS_VERSION = '0.1.0';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const defaultOutRoot = path.resolve(repoRoot, 'exports', 'harness');
const runtimeSource = path.join(__dirname, 'lib', 'cockpit-panel-runtime.js');
const divisionPanelAssetSource = path.join(repoRoot, 'public', 'models', 'cockpit_builder', 'division_panel.glb');

main().catch((error) => {
  console.error(`cockpit harness: ${error.message}`);
  process.exitCode = 1;
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.specPath) {
    printHelp();
    return;
  }

  const specPath = path.resolve(process.cwd(), args.specPath);
  const spec = JSON.parse(await readFile(specPath, 'utf8'));
  const layout = buildLayout(spec, specPath, args.name);
  const outRoot = args.out ? path.resolve(process.cwd(), args.out) : defaultOutRoot;
  const packageName = `${slug(layout.name)}_${timestampForPath(layout.exportedAt)}`;
  const packageDir = path.join(outRoot, packageName);

  await writePackage(packageDir, spec, layout, specPath);

  console.log(`Generated cockpit panel package: ${packageDir}`);
  console.log(`Panels: ${layout.panels.length}`);
  console.log(`Controls: ${countControls(layout)}`);
  console.log(`Endpoints: ${collectEndpoints(layout).length}`);
}

function parseArgs(argv) {
  const args = { specPath: '', out: '', name: '', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--out') {
      args.out = requireValue(argv, (index += 1), '--out');
    } else if (arg === '--name') {
      args.name = requireValue(argv, (index += 1), '--name');
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option "${arg}".`);
    } else if (!args.specPath) {
      args.specPath = arg;
    } else {
      throw new Error(`Unexpected argument "${arg}".`);
    }
  }
  return args;
}

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value.`);
  return value;
}

function printHelp() {
  console.log(`Cockpit harness panel generator

Usage:
  node tools/cockpit-harness/generate-panel.mjs <spec.json> [--out <folder>] [--name <package-name>]

Examples:
  node tools/cockpit-harness/generate-panel.mjs tools/cockpit-harness/examples/agent-overhead.panel.json
  node tools/cockpit-harness/generate-panel.mjs tools/cockpit-harness/examples/agent-overhead.panel.json --out "../Game Resources/cockpit building/harness-exports"
`);
}

function buildLayout(inputSpec, specPath, forcedName = '') {
  const packageSpec = normalizePackageSpec(inputSpec, specPath, forcedName);
  const exportedAt = new Date().toISOString();
  const panels = packageSpec.panels.map((panelSpec, index) => normalizePanel(panelSpec, index));
  ensureUniquePanelIds(panels);
  ensureUniqueControlIds(panels);

  return {
    version: HARNESS_VERSION,
    name: packageSpec.name,
    title: packageSpec.title,
    description: packageSpec.description || '',
    generatedBy: 'machinehum-cockpit-harness',
    exportedAt,
    sourceSpec: path.basename(specPath),
    coordinateSystem: {
      units: 'meters',
      panelFace: '+Z',
      rotations: 'degrees',
      specGridOrigin: 'top-left',
      layoutGridOrigin: 'bottom-left',
    },
    catalog: CONTROL_CATALOG.map((type) => ({
      id: type.id,
      name: type.name,
      label: type.label,
      category: type.category,
      footprint: type.footprint,
      states: type.states,
      labelSlots: type.labelSlots,
      endpoints: type.endpoints,
      defaultLabels: type.defaultLabels,
    })),
    panels,
  };
}

function normalizePackageSpec(inputSpec, specPath, forcedName) {
  if (!inputSpec || typeof inputSpec !== 'object') throw new Error('Spec must be a JSON object.');

  if (Array.isArray(inputSpec.panels) && !inputSpec.size) {
    if (!inputSpec.panels.length) throw new Error('Package specs must include at least one panel.');
    const name = forcedName || inputSpec.name || path.basename(specPath, path.extname(specPath));
    return {
      name: slug(name),
      title: inputSpec.title || humanize(name),
      description: inputSpec.description || '',
      panels: inputSpec.panels.map((panel, index) => ({
        ...(inputSpec.defaults || {}),
        ...panel,
        name: panel.name || `${name}_panel_${index + 1}`,
      })),
    };
  }

  const name = forcedName || inputSpec.name || path.basename(specPath, path.extname(specPath));
  return {
    name: slug(name),
    title: inputSpec.title || humanize(name),
    description: inputSpec.description || '',
    panels: [{ ...inputSpec, name }],
  };
}

function normalizePanel(panelSpec, index) {
  const panelName = panelSpec.name || `panel_${index + 1}`;
  const id = slug(panelSpec.id || panelName);
  const width = positiveNumber(panelSpec.size?.width, `panels[${index}].size.width`);
  const height = positiveNumber(panelSpec.size?.height, `panels[${index}].size.height`);
  const thickness = optionalPositiveNumber(panelSpec.size?.thickness, `panels[${index}].size.thickness`, 0.12);
  const cols = positiveInteger(panelSpec.grid?.cols, `panels[${index}].grid.cols`);
  const rows = positiveInteger(panelSpec.grid?.rows, `panels[${index}].grid.rows`);
  const section = createMainSection(width, height, cols, rows);
  const divisions = (panelSpec.divisions || []).map((division, divisionIndex) =>
    normalizeDivision(division, divisionIndex, section, panelName)
  );
  const controls = (panelSpec.controls || []).map((control, controlIndex) =>
    normalizeControl(control, controlIndex, section, divisions, panelName)
  );

  return {
    id,
    name: panelName,
    width,
    height,
    thickness,
    color: panelSpec.color || '#555852',
    position: vector(panelSpec.position),
    rotation: vector(panelSpec.rotation),
    sections: [section],
    divisions,
    controls,
  };
}

function createMainSection(width, height, cols, rows) {
  return {
    id: 'main',
    name: 'Main',
    bounds: {
      x: -width / 2,
      y: -height / 2,
      w: width,
      h: height,
    },
    grid: { cols, rows, rowOrigin: 'bottom' },
  };
}

function normalizeDivision(division, index, section, panelName) {
  if (!division || typeof division !== 'object') throw new Error(`Division ${index} on ${panelName} must be an object.`);
  const sourceCell = normalizeSourceCell(division.cell, section, `division "${division.id || index}"`);
  const cell = toLayoutCell(sourceCell, section);
  const bounds = cellToBounds(cell, section);
  return {
    id: slug(division.id || `division_${index + 1}`),
    name: division.name || humanize(division.id || `Division ${index + 1}`),
    sectionId: division.sectionId || section.id,
    style: division.style || 'raised-subpanel',
    sourceCell,
    cell,
    bounds,
    border: optionalPositiveNumber(division.border, `division "${division.id || index}".border`, 0.045),
    height: optionalPositiveNumber(division.height, `division "${division.id || index}".height`, 0.05),
    screws: division.screws || 'auto-corners-and-long-edges',
    asset: division.asset || {
      id: 'division_panel_glb',
      type: 'glb',
      path: 'assets/division_panel.glb',
      fit: 'stretch-to-bounds',
    },
  };
}

function normalizeControl(control, index, section, divisions, panelName) {
  if (!control || typeof control !== 'object') throw new Error(`Control ${index} on ${panelName} must be an object.`);
  const type = CONTROL_CATALOG.find((item) => item.id === control.type);
  if (!type) throw new Error(`Unknown control type "${control.type}" on ${panelName}.`);

  const sourceCell = normalizeSourceCell(
    control.cell,
    section,
    `control "${control.id || index}"`,
    type.footprint
  );
  const cell = toLayoutCell(sourceCell, section);
  const containedDivision = findContainingDivision(cell, divisions);
  const id = slug(control.id || `${type.name}_${index + 1}`);
  const group = control.group || containedDivision?.id || slug(panelName);
  const labels = { ...(type.defaultLabels || {}), ...(control.labels || {}) };
  const endpoints = buildEndpointMap(type, control.endpoints || {}, group, id);

  return {
    id,
    type: type.id,
    typeName: type.name,
    category: type.category,
    sectionId: control.sectionId || section.id,
    divisionId: containedDivision?.id || '',
    sourceCell,
    cell,
    labels,
    group,
    state: control.state || type.states?.[0] || 'off',
    endpoints,
    animation: animationForType(type),
    metadata: control.metadata || {},
  };
}

function normalizeSourceCell(cell, section, label, fallbackSize = { w: 1, h: 1 }) {
  if (!cell || typeof cell !== 'object') throw new Error(`${label} requires a cell.`);
  const normalized = {
    col: nonNegativeInteger(cell.col, `${label}.cell.col`),
    row: nonNegativeInteger(cell.row, `${label}.cell.row`),
    w: positiveInteger(cell.w ?? fallbackSize.w ?? 1, `${label}.cell.w`),
    h: positiveInteger(cell.h ?? fallbackSize.h ?? 1, `${label}.cell.h`),
  };
  if (normalized.col + normalized.w > section.grid.cols) {
    throw new Error(`${label} cell exceeds panel columns.`);
  }
  if (normalized.row + normalized.h > section.grid.rows) {
    throw new Error(`${label} cell exceeds panel rows.`);
  }
  return normalized;
}

function toLayoutCell(sourceCell, section) {
  return {
    col: sourceCell.col,
    row: section.grid.rows - sourceCell.row - sourceCell.h,
    w: sourceCell.w,
    h: sourceCell.h,
  };
}

function cellToBounds(cell, section) {
  const cellWidth = section.bounds.w / section.grid.cols;
  const cellHeight = section.bounds.h / section.grid.rows;
  return {
    x: round(section.bounds.x + cell.col * cellWidth),
    y: round(section.bounds.y + cell.row * cellHeight),
    w: round(cell.w * cellWidth),
    h: round(cell.h * cellHeight),
  };
}

function findContainingDivision(cell, divisions) {
  return divisions.find((division) => {
    const divCell = division.cell;
    return (
      cell.col >= divCell.col &&
      cell.row >= divCell.row &&
      cell.col + cell.w <= divCell.col + divCell.w &&
      cell.row + cell.h <= divCell.row + divCell.h
    );
  });
}

function buildEndpointMap(type, supplied, group, controlId) {
  const endpoints = {};
  for (const eventName of type.endpoints || []) {
    endpoints[eventName] = supplied[eventName] || `${group}.${controlId}.${eventName}`;
  }
  for (const [eventName, endpoint] of Object.entries(supplied)) {
    endpoints[eventName] = endpoint;
  }
  return endpoints;
}

function animationForType(type) {
  if (type.category === 'pushbutton') return { kind: 'press', axis: 'z', travel: 0.035 };
  if (type.category === 'rocker') return { kind: 'rock', axis: 'x', degrees: 18 };
  if (type.category === 'toggle') return { kind: 'flip', axis: 'x', degrees: 25 };
  if (type.category === 'guarded-toggle') return { kind: 'guarded-flip', axis: 'x', degrees: 25 };
  if (type.category === 'rotary-selector') return { kind: 'detented-rotate', axis: 'z', degreesPerStep: 31.5 };
  if (type.category === 'rotary-encoder') return { kind: 'continuous-rotate', axis: 'z', degreesPerStep: 12 };
  if (type.category === 'display') return { kind: 'display-text' };
  if (type.category === 'lamp') return { kind: 'emissive-lamp' };
  if (type.category === 'push-pull') return { kind: 'push-pull', axis: 'z', travel: 0.08 };
  if (type.category === 'keypad') return { kind: 'per-key-press', axis: 'z', travel: 0.02 };
  return { kind: 'static' };
}

async function writePackage(packageDir, sourceSpec, layout, specPath) {
  const manifest = {
    id: slug(layout.name),
    name: layout.title || layout.name,
    version: layout.version,
    generatedBy: layout.generatedBy,
    generatedAt: layout.exportedAt,
    sourceSpec: path.basename(specPath),
    layout: 'layout/cockpit-layout.json',
    runtime: 'runtime/cockpit-layout.generated.js',
    assets: {
      divisionPanel: 'assets/division_panel.glb',
    },
    controlCount: countControls(layout),
    divisionCount: countDivisions(layout),
    endpoints: collectEndpoints(layout),
  };

  await mkdir(path.join(packageDir, 'layout'), { recursive: true });
  await mkdir(path.join(packageDir, 'runtime'), { recursive: true });
  await mkdir(path.join(packageDir, 'spec'), { recursive: true });
  await mkdir(path.join(packageDir, 'assets'), { recursive: true });

  await writeJson(path.join(packageDir, 'manifest.json'), manifest);
  await writeJson(path.join(packageDir, 'package.json'), {
    name: manifest.id,
    private: true,
    type: 'module',
    version: manifest.version,
    peerDependencies: {
      three: '>=0.150.0',
    },
  });
  await writeJson(path.join(packageDir, 'layout', 'cockpit-layout.json'), layout);
  await writeJson(path.join(packageDir, 'spec', 'source.panel.json'), sourceSpec);
  await writeFile(path.join(packageDir, 'README.md'), renderPackageReadme(layout, manifest), 'utf8');
  await writeFile(path.join(packageDir, 'runtime', 'cockpit-layout.generated.js'), renderLayoutModule(layout), 'utf8');
  await copyFile(runtimeSource, path.join(packageDir, 'runtime', 'cockpit-panel-runtime.js'));
  await copyFile(divisionPanelAssetSource, path.join(packageDir, 'assets', 'division_panel.glb'));
}

function renderLayoutModule(layout) {
  return `import {
  createCockpitPanel,
  createCockpitRuntime,
  loadDivisionPanelTemplate,
  setCockpitThree,
  setDivisionPanelTemplate,
} from './cockpit-panel-runtime.js';

export const cockpitLayout = ${JSON.stringify(layout, null, 2)};

export const cockpitAssets = {
  divisionPanel: new URL('../assets/division_panel.glb', import.meta.url).href,
};

export {
  createCockpitPanel,
  createCockpitRuntime,
  loadDivisionPanelTemplate,
  setCockpitThree,
  setDivisionPanelTemplate,
};

export async function loadCockpitAssets(options = {}) {
  if (options.THREE) setCockpitThree(options.THREE);
  const divisionPanelTemplate = await loadDivisionPanelTemplate({
    GLTFLoader: options.GLTFLoader,
    loader: options.loader || options.gltfLoader,
    url: options.divisionPanelUrl || cockpitAssets.divisionPanel,
  });
  return { divisionPanelTemplate };
}

export function createCockpitPackage(options = {}) {
  const root = createCockpitPanel({
    THREE: options.THREE,
    layout: cockpitLayout,
    endpointHandlers: options.endpointHandlers || {},
    divisionPanelTemplate: options.divisionPanelTemplate,
  });
  return { root, layout: cockpitLayout };
}
`;
}

function renderPackageReadme(layout, manifest) {
  const endpointLines = manifest.endpoints
    .slice(0, 40)
    .map((endpoint) => `- \`${endpoint.controlId}.${endpoint.eventName}\` -> \`${endpoint.endpoint}\``)
    .join('\n');
  const overflow = manifest.endpoints.length > 40 ? `\n- ... ${manifest.endpoints.length - 40} more` : '';
  return `# ${layout.title || layout.name}

Generated by MachineHum Cockpit Harness at ${layout.exportedAt}.

## Import

\`\`\`js
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  cockpitLayout,
  loadCockpitAssets,
  createCockpitPackage,
  createCockpitRuntime,
} from './runtime/cockpit-layout.generated.js';

const assets = await loadCockpitAssets({ THREE, GLTFLoader });
const { root } = createCockpitPackage({ THREE, ...assets });
scene.add(root);

const runtime = createCockpitRuntime({
  THREE,
  root,
  camera,
  domElement: renderer.domElement,
  endpointHandlers: {
    // '${manifest.endpoints[0]?.endpoint || 'panel.control.onPress'}': ({ control, eventName }) => {}
  },
});
\`\`\`

## Contents

- Panels: ${layout.panels.length}
- Controls: ${manifest.controlCount}
- Divisions: ${manifest.divisionCount}
- Endpoints: ${manifest.endpoints.length}

## Endpoints

${endpointLines || '- None'}${overflow}
`;
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function countControls(layout) {
  return layout.panels.reduce((sum, panel) => sum + (panel.controls || []).length, 0);
}

function countDivisions(layout) {
  return layout.panels.reduce((sum, panel) => sum + (panel.divisions || []).length, 0);
}

function collectEndpoints(layout) {
  const endpoints = [];
  for (const panel of layout.panels) {
    for (const control of panel.controls || []) {
      for (const [eventName, endpoint] of Object.entries(control.endpoints || {})) {
        endpoints.push({
          panelId: panel.id,
          controlId: control.id,
          group: control.group,
          eventName,
          endpoint,
        });
      }
    }
  }
  return endpoints;
}

function ensureUniquePanelIds(panels) {
  const seen = new Set();
  for (const panel of panels) {
    if (seen.has(panel.id)) throw new Error(`Duplicate panel id "${panel.id}".`);
    seen.add(panel.id);
  }
}

function ensureUniqueControlIds(panels) {
  const seen = new Set();
  for (const panel of panels) {
    for (const control of panel.controls || []) {
      if (seen.has(control.id)) throw new Error(`Duplicate control id "${control.id}" across package.`);
      seen.add(control.id);
    }
  }
}

function vector(value = {}) {
  return {
    x: Number(value.x || 0),
    y: Number(value.y || 0),
    z: Number(value.z || 0),
  };
}

function positiveNumber(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be a positive number.`);
  return number;
}

function optionalPositiveNumber(value, label, fallback) {
  if (value === undefined || value === null) return fallback;
  return positiveNumber(value, label);
}

function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new Error(`${label} must be a positive integer.`);
  return number;
}

function nonNegativeInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new Error(`${label} must be a non-negative integer.`);
  return number;
}

function timestampForPath(isoDate) {
  return isoDate.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function slug(value) {
  return String(value || 'cockpit_panel')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'cockpit_panel';
}

function humanize(value) {
  return String(value || 'Cockpit Panel')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function round(value) {
  return Math.round(value * 1000000) / 1000000;
}
