# Krishna Mandir rendering

Start the Express backend and Vite frontend with `npm run dev` in each directory. Open `/tour/krishna-mandir`. Select **Clear Day** for daylight or **Night Thunderstorm** for reflected oil lamps. Use the eye button to hide or restore the guide, markers and controls. The user’s last weather selection persists.

## Assets and scope

The original main temple GLB, marker data, SfM data and site photographs are unchanged. The arrangement of the secondary buildings and the distant street are artistic additions. They do not record the actual positions or appearance of buildings in the square.

- [Brick Floor 02](https://polyhaven.com/a/brick_floor_02) by Charlotte Baglioni, Poly Haven, CC0. The three 1K WebP files in `backend/assets/textures` supply sRGB base color, OpenGL tangent-space normals and roughness. The repeat length in the tour is 1.87 m.
- [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, Poly Haven, CC0. The sky shader uses the upper hemisphere of the tonemapped panorama in `clouds.webp` as a cloud mask. Simulated weather determines the light and color.
- [Newar street](../backend/assets/textures/newar-street.webp) was created with the built-in imagegen tool. Its alpha channel cuts out the skyline. The window shader is aligned to the current 2172 × 724 texture. Update the window centres if the artwork changes.

## Rebuilding the soft shadows

The checked-in visibility files work without extra software on the client or server. After changing either GLB, run the following from the repository root. The baker expects static indexed triangles with position and normal attributes in the GLB binary buffer.

```sh
uv run --python 3.12 --with numpy --with embreex scripts/bake-occlusion.py
```

The script casts 96 rays per vertex and saves one byte per vertex in scene traversal order. Regenerate both files even when only the order of meshes or vertices changes. The client skips missing or mismatched counts. The data attenuates indirect light, so changing the sun and weather works without rebaking.

## Walking visitors

The visitors use the rigs and walk cycles from Grab3D’s [Woman in Sweater](https://grab3d.com/models/characters/woman-in-sweater/) and [Man in T-Shirt](https://grab3d.com/models/characters/man-in-t-shirt/), both CC0. The project adds fitted clothing, jewellery and a topi to the same skinned meshes. The outfits are artistic interpretations. The [Haku Patasi reference](https://english.onlinekhabar.com/haku-patasi-traditional-wear-nepal.html) informed the pleated black wrap, red borders, white waist wrap and diagonal shawl. The courtyard outfit takes inspiration from [daura suruwal and Dhaka topi](https://www.jatralaya.com/attire/).

The files `patan-woman.glb` and `patan-man.glb` have 40,860 and 23,608 triangles, respectively. Each 1280 × 1024 colour atlas includes a 256-pixel strip on the right for face details sampled at the original 2048 × 2048 resolution. The 640 × 512 normal map follows the same layout. The eyes in `visitor-face.js` use the original bind coordinates in metres so the lids stay aligned as the head turns. Visitors blink independently and close their eyes during the bow.

Preserve the UV coordinates when exporting. The first tile holds the scan. The integer part of U identifies the wrap (2), belt (3), shawl (4), tunic (5), jewellery (6), topi (7), hair thread (8) and sleeves (9). In `visitor-clothing.js`, the vertex shader moves loose fabric before skinning, with the same displacement in the sun shadow pass. The waist, cuffs and shoulder stay pinned. Per-visitor uniforms smooth the effects of stride, turns, breathing, arm movement and bowing without a separate cloth simulation.

The `walk`, `observe` and `namaste` clips blend as each person slows, faces the temple and stops. The walk advances by distance, with 1.354 m per cycle on the terrace and 1.472 m in the courtyard before scaling.

Low quality loads one terrace visitor with diffuse shading. Medium adds a courtyard visitor. High adds a third visitor on a wider route, sharing the second model’s geometry and textures with an independent skeleton. Test with `?tier=low&env=night`, check both hands and feet through stops, and use `?people=0` to hide the visitors.

## Moving lamp shadows

The night tour blends eight views of the static temple around each flame as it bends and grows. The lamp bowl casts a separate soft shadow. A visitor crosses the front platform and a pigeon forages on the left.

The lamp shader checks the path from each flame to the stone against simple rounded shapes that follow the nearest visitor and bird. This includes the guide pigeon when it is closer. Each actor uses up to eight shapes. Their contribution fades out by 1.95 m from the lamp. This approximation keeps the cost bounded and does not resolve individual feathers or loose clothing. Hidden actors cast no shadows. The tour supports `?people=0` to hide the visitors, `?pigeons=0` to hide the flock and `?guide=0` to hide the guide.

After changing the temple shape or lamp positions, update `LAMPS` in `scripts/bake-diyo-shadows.py` with the seated `[x, y, z, scale]` values from `TourAtmosphereProps._diyoSpots`. Run this command from the repository root to regenerate `backend/assets/models/krishna-diyo.bin`.

```sh
uv run --python 3.12 --with numpy --with embreex scripts/bake-diyo-shadows.py
```

The shader checks for matching positions and scales within 0.001. Unmatched lamps retain their flicker and bowl shadows. Check the inner faces of the lower lions and the edges of the steps at night.

## Rendering checks

Try `?tier=low&hud=1`, `?tier=mid&hud=1` and `?tier=high&hud=1`. Low uses diffuse materials. Mid adds normal and roughness maps and moving rain ripples. High adds a 512 × 320 mirrored render for wet paving in the virtual tour, capped at 15 captures per second. Marker AR uses the lighter wet surface shader with no mirror pass. Check the front view, steps, approach from the side, live weather, and an actual printed marker on target phones before a public demo.

## Image generation prompt

> A photorealistic architectural texture for the distant edge of a virtual heritage square in Patan, Nepal. Ultra wide 3:1 panoramic straight-on orthographic elevation photograph, a long uninterrupted street wall of about 14 varied, contiguous traditional Newar three- and four-storey townhouses and arcades. Ornately carved dark wooden bay windows, tiny open shadowed doorways and shopfronts, warm weathered terracotta brickwork, patches of pale ochre limewash, uneven tiled sloping roof silhouettes, some roof terrace railings and plants, a couple of mature green trees between buildings. Neutral soft daylight, realistic architectural documentary photography, exquisite fine detail, restrained natural colors. Each facade has a different height, width and design. Flat level horizontal baseline. EXTEND THE ROW EDGE TO EDGE, buildings continue off the left and right, tileable horizontally. Front elevation, parallel verticals, no perspective convergence. Genuine transparent cutout above the roofs, no sky, no ground or foreground below the buildings. No people, vehicles, signage, text, watermarks or borders. No large temples.
