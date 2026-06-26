# Cockpit Harness

This harness lets a coding agent generate a ready-to-import Three.js cockpit panel package from a compact JSON spec. It is meant for fast agent workflows: describe the panel in JSON, run one command, then import the generated runtime module into any Three.js project.

## Generate A Panel

```sh
node tools/cockpit-harness/generate-panel.mjs tools/cockpit-harness/examples/agent-overhead.panel.json
```

Use `--out` to choose the destination:

```sh
node tools/cockpit-harness/generate-panel.mjs tools/cockpit-harness/examples/agent-overhead.panel.json --out "../Game Resources/cockpit building/harness-exports"
```

Use `--name` to override the generated package name:

```sh
node tools/cockpit-harness/generate-panel.mjs tools/cockpit-harness/examples/agent-overhead.panel.json --name mech_power_panel
```

## Output

Each generated package contains:

- `layout/cockpit-layout.json`: canonical panel layout.
- `runtime/cockpit-layout.generated.js`: importable layout module.
- `runtime/cockpit-panel-runtime.js`: small Three.js runtime helper.
- `assets/division_panel.glb`: scalable division-panel shape.
- `spec/source.panel.json`: the original input spec.
- `manifest.json`: package metadata.
- `package.json`: ESM marker and Three.js peer dependency.

## Use In A Three.js Project

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  cockpitLayout,
  loadCockpitAssets,
  createCockpitPanel,
  createCockpitRuntime,
} from './runtime/cockpit-layout.generated.js';

const assets = await loadCockpitAssets({ THREE, GLTFLoader });
const panelRoot = createCockpitPanel({ THREE, layout: cockpitLayout, ...assets });
scene.add(panelRoot);

const cockpitRuntime = createCockpitRuntime({
  THREE,
  root: panelRoot,
  camera,
  domElement: renderer.domElement,
  endpointHandlers: {
    'electrical.toggleBattery': ({ control }) => {
      console.log('battery clicked', control.id);
    },
  },
});
```

The runtime uses each control's `endpoints` map. Agents can leave endpoint strings as stubs and wire them to game systems later.

## Spec Notes

- `size.width` and `size.height` are panel dimensions in Three.js units.
- `grid.cols` and `grid.rows` define the snap grid.
- Spec grid coordinates are top-left origin: `cell.row: 0` is the top row.
- `divisions` create raised rectangular subpanels with borders and screws.
- `controls[].type` must match a catalog ID from `src/cockpitBuilder/catalog.js`.
- `cell.col` / `cell.row` are zero-based grid coordinates.

## Control Types

- `BS-001`: square illuminated pushbutton.
- `BS-002`: rectangular illuminated pushbutton.
- `BS-003`: rectangular rocker switch.
- `BS-004`: bat toggle switch.
- `BS-005`: guarded toggle switch.
- `BS-006`: large rotary selector.
- `BS-007`: small rotary encoder.
- `BS-008`: segmented numeric display.
- `BS-009`: indicator lamp.
- `BS-010`: push-pull breaker knob.
- `BS-011`: keypad grid.
- `BS-013`: panel fastener.

## Multi-Panel Specs

The generator also accepts package specs:

```json
{
  "name": "cockpit_cluster",
  "defaults": {
    "size": { "width": 3, "height": 2, "thickness": 0.12 },
    "grid": { "cols": 12, "rows": 8 }
  },
  "panels": [
    { "name": "left_console", "controls": [] },
    { "name": "overhead", "controls": [] }
  ]
}
```
