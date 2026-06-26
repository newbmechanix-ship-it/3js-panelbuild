![3JS Panelbuild cover](./public/cover.png)

# 3JS Panelbuild

Small Three.js cockpit-panel builder and export harness for quickly laying out functional game cockpit panels.

The editor lets you create panels, drag out raised division plates, place cockpit-style controls, import GLB cockpit shells, and export JSON, JS runtime modules, and GLB packages that can be wired into another Three.js project.

## Run

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. The app runs at `/`.

## Build

```sh
npm run build
```

## Agent Harness

Generate a panel package from a JSON spec:

```sh
npm run cockpit:harness -- tools/cockpit-harness/examples/agent-overhead.panel.json
```

Generated packages include:

- canonical layout JSON
- importable Three.js runtime module
- scalable `division_panel.glb` asset
- source spec and manifest

## Notes

- Division panels use `public/models/cockpit_builder/division_panel.glb`.
- Division panel bodies scale to the user-defined rectangle while screw meshes stay constant size.
- The editor's Save Folder action writes generated packages under `exports/cockpit-builder/`.
