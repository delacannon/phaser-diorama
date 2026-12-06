# API reference

phaser-diorama 1.0.0. Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

- [plugin](./plugin.md) - The DioramaPlugin scene plugin (the main entry point) and its config type: `DioramaPlugin`, `DioramaConfig`, `PhaserAnimationData`, `VERSION`
- [world](./world.md) - The World, its tile/wall/light/collision/height maps, tiles, meshes and sector culling: `CollisionMap`, `CulledSectors`, `HeightGeometry`, `HeightMap`, `LightMap`, `Map`, `StackedCollisionMap`, `StackedHeightMap`, `StoreyStack`, `Tile`, `TileMap`, `TileMesh`, `WallMap`, `World`, `DiagonalCorner`, `GeometryMap`, `HeightMapOptions`, `LevelData`, `LevelEntity`, `LevelLayer`, `LevelStorey`, `MeshGroup`, `PointLight`, `Portal`, `Sector`, `SectorEntity`, `Storey`, `TraceResult`, `MapData`, `MapOrientation`, `TileAnims`, `DIAGONAL`, `MAX_STOREYS`, `STAIRS`
- [entities](./entities.md) - The Entity base class, its helper types, events and entity pooling: `Entity`, `EntityClass`, `EntitySettings`, `enableEntityPool`, `EntityEvents`, `WorldEvents`
- [renderer](./renderer.md) - The WebGL renderer, its shader programs, cameras, quads, textures and stereo settings.: `DioramaImage`, `OrthoCamera`, `PerspectiveCamera`, `Program`, `Quad`, `Renderer`, `StereoSettings`, `Camera`, `Color`, `Fog`, `HMDState`, `GLTexture`, `ImageSource`, `createShaderSource`, `MAX_LIGHTS`, `Shaders`
- [hud](./hud.md) - The 2D overlay drawn by the diorama renderer (Hud), its bitmap Font and HudTile: `Font`, `Hud`, `HudTile`, `CanvasFontOptions`, `FontChar`, `FontData`
- [display](./display.md) - The View3D Game Object, the Sky panorama, the 3D LoadingScreen and the DebugOverlay: `DebugOverlay`, `LoadingScreen`, `Sky`, `View3D`
- [animations](./animations.md) - Frame sequence animations (Animation) and the sprite sheets they play (AnimationSheet): `Animation`, `AnimationSheet`, `SheetFrame`
- [time](./time.md) - The Timer and the global game clock it runs on: `Timer`
- [math](./math.md) - 4x4 matrix helpers (Mat4) and small numeric utilities (angles, limit, mapRange): `Mat4`, `limit`, `mapRange`, `mat4Create`, `mat4Identity`, `mat4Multiply`, `mat4Ortho`, `mat4Perspective`, `mat4PerspectiveTan`, `mat4RotateX`, `mat4RotateY`, `mat4RotateZ`, `mat4Scale`, `mat4Translate`, `toDeg`, `toRad`, `DEG_TO_RAD`, `RAD_TO_DEG`
- [tilemaps](./tilemaps.md) - Conversion of Phaser Tilemaps (e.g. from Tiled) into Diorama level data: `TilemapLevelOptions`, `levelFromTilemap`
