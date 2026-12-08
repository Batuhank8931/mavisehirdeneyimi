---
name: mavisehir-3d-architect
description: Develop, extend, and debug the Mavişehir 3D open-world Three.js/Vite exploration game. Use when adding 3D models, environment props, HUD elements, player mechanics, collision boxes, or updating map/stage configurations.
---

# Mavişehir 3D — Project Architecture & Coding Rules

This is a vanilla JavaScript + Three.js (`r187`) + Vite open-world exploration prototype of İzmir Mavişehir (Karşıyaka / Pamukkale Sitesi). Keep changes modular, lightweight, and free of unnecessary external dependencies.

## 1. Directory & File Map
Always inspect only the relevant module before editing:
- `index.html` & `src/style.css`: Loader (`#loader`), Start overlay (`#start-overlay`), and HUD (`#hud`, `#minimap`, `#stats`, `#district`).
- `src/main.js`: Entry point, Three.js renderer/scene/lighting setup, `requestAnimationFrame` loop, and module orchestration.
- `src/stage1Config.js`: Coordinate bounds, layout definitions, building counts/placements, and stage constants.
- `src/world.js`: World assembly, terrain/roads, instantiating models from `src/models/`, and registering colliders.
- `src/models/ApartmentBlockModel.js`: Procedural high-rise residence models (tiered towers, steel-blue & rose facade bands, white columns).
- `src/models/VillaModel.js`: Procedural 2-story villa models with tiled roofs and yard boundaries.
- `src/models/CenterPark.js`: Central park geometry, pathways, benches, and park props.
- `src/models/geometryUtils.js`: Shared geometry builders, UV-mapping helpers, and mesh merging utilities.
- `src/textures.js`: Procedural canvas-generated PBR textures (albedo, roughness, bump maps). Never rely on missing external image files unless placed in `public/`.
- `src/player.js`: Player controller (WASD movement, Shift sprint, Space jump, gravity, ground clamping).
- `src/camera.js`: Third-person / over-the-shoulder camera follow, mouse look (PointerLock), and scroll-wheel zoom.
- `src/collision.js`: Spatial/AABB sliding collision detection against world obstacles.
- `src/input.js`: Keyboard, mouse, and PointerLock state management.
- `src/minimap.js`: 2D `<canvas>` top-down radar rendering player position, heading, and nearby landmarks.
- `fetch_map.py` & `data/`: OpenStreetMap data extraction scripts and JSON map datasets.
- `vite.config.js`: Vite build and preview server config (`allowedHosts` configured for `mavisehirdeneyimi.com`).

## 2. Core Engineering Rules
1. **Procedural Assets First:** Generate textures via `src/textures.js` and meshes via `src/models/*` + `src/models/geometryUtils.js`. Reuse materials and geometries (`InstancedMesh` or merged buffer geometries) to maintain 60 FPS.
2. **Collision Synchronization:** Whenever adding a new solid building, wall, fence, or prop in `src/world.js` or `src/models/*`, register its bounding box/collider in `src/collision.js` so the player cannot walk through it.
3. **Minimap Synchronization:** New major landmarks, roads, or zones added to `src/stage1Config.js` / `src/world.js` should also be reflected in `src/minimap.js`.
4. **Coordinate & Scale Consistency:** Respect the existing world scale and ground plane (`Y = 0` unless terrain elevation is explicitly queried) defined in `src/stage1Config.js`.
5. **Context Efficiency:** Do not read large files inside `data/` or `dist/` unless explicitly asked. Read `src/stage1Config.js` and the target module first.

## 3. Verification Checklist
Before finishing a task:
- Ensure all ES module imports use explicit `.js` extensions (e.g., `./models/VillaModel.js`).
- Verify `npm run build` succeeds without Vite bundling errors.
